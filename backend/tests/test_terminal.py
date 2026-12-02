import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import asyncssh
from starlette.websockets import WebSocketState

os.environ.setdefault("SECRET_KEY", "test-only-" + "x" * 48)
from app.core.security import create_access_token
from app.routers import terminal


class LocalSSH(asyncssh.SSHServer):
    def password_auth_supported(self):
        return True

    def validate_password(self, username, password):
        return (username, password) == ("operator", "test-password")


class TerminalTests(unittest.IsolatedAsyncioTestCase):
    async def session(self, role="admin", trusted=True, password="test-password"):
        host = "127.0.0.1"
        key = asyncssh.generate_private_key("ssh-ed25519")
        identifier = uuid4()
        user = SimpleNamespace(username=str(identifier), role=role, is_active=True)
        auth = create_access_token(user.username)
        db = AsyncMock()
        db.execute.return_value = MagicMock()
        db.execute.return_value.scalar_one_or_none.return_value = user
        db.get.return_value = SimpleNamespace(ip_address=host)
        db_context = MagicMock()
        db_context.__aenter__.return_value = db
        queue = asyncio.Queue()
        queue.put_nowait({"token": auth})
        queue.put_nowait({"username": "operator", "password": password})
        queue.put_nowait({"type": "input", "data": "hello\n"})
        ws = AsyncMock()
        ws.headers = {"origin": "https://dashboard.test"}
        ws.client_state = WebSocketState.CONNECTED
        ws.receive_json.side_effect = queue.get

        async def echo(process):
            process.stdout.write("received " + await process.stdin.readline())
            process.exit(0)

        connect = asyncssh.connect
        async with asyncssh.listen(host, 0, server_factory=LocalSSH, server_host_keys=[key],
                                   process_factory=echo, line_editor=False) as listener:
            def local_connect(address, **options):
                self.assertEqual(options.pop("port"), 22)
                return connect(address, port=listener.get_port(), **options)

            with tempfile.TemporaryDirectory() as directory:
                pin = key if trusted else asyncssh.generate_private_key("ssh-ed25519")
                (Path(directory) / str(identifier)).write_text(host + " " + pin.export_public_key().decode())
                with patch.object(terminal, "host_directory", Path(directory)), \
                     patch.object(terminal, "AsyncSessionLocal", return_value=db_context), \
                     patch.object(asyncssh, "connect", side_effect=local_connect), \
                     patch.dict(os.environ, TERMINAL_ORIGIN=ws.headers["origin"]):
                    await asyncio.wait_for(terminal.terminal(ws, identifier), 10)
        return ws

    async def test_interactive_session(self):
        ws = await self.session()
        messages = [call.args[0] for call in ws.send_json.await_args_list]
        self.assertIn({"type": "ready"}, messages)
        self.assertIn("received hello", "".join(m["data"] for m in messages if m["type"] == "output"))

    async def test_changed_host_key(self):
        ws = await self.session(trusted=False)
        self.assertIn("Host key", ws.close.await_args.kwargs["reason"])

    async def test_viewer_denied_before_login(self):
        ws = await self.session(role="viewer")
        ws.send_json.assert_not_awaited()
        self.assertIn("admin", ws.close.await_args.kwargs["reason"])

    async def test_wrong_password(self):
        ws = await self.session(password="wrong")
        self.assertIn("ditolak", ws.close.await_args.kwargs["reason"])
