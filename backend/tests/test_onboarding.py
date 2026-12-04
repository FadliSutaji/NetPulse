import asyncio
import base64
import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.update(
    SECRET_KEY="test-only-" + "x" * 48,
    DATABASE_URL="sqlite+aiosqlite:///:memory:",
    TELEGRAM_BOT_TOKEN="",
    TELEGRAM_CHAT_ID="",
    DISCORD_WEBHOOK_URL="",
    BOOTSTRAP_ADMIN_PASSWORD="",
)

import asyncssh
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

import app.models  # noqa: F401
from app.core.security import create_access_token, get_password_hash
from app.database import AsyncSessionLocal, Base, engine
from app.models.server import Server
from app.models.user import User
from app.routers import auth, onboarding, servers, terminal


class LocalProvisionSSH(asyncssh.SSHServer):
    def password_auth_supported(self):
        return True

    def validate_password(self, username, password):
        return (username, password) == ("ubuntu", "ssh-pass-123")


class OnboardingTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)
        app = FastAPI()
        app.include_router(auth.router)
        app.include_router(servers.router)
        app.include_router(onboarding.router)
        self.client = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")
        onboarding._ssh_attempts.clear()

        async with AsyncSessionLocal() as db:
            db.add(User(username="admin", email="admin@example.com", hashed_password=get_password_hash("admin-password-123"), role="admin"))
            db.add(User(username="viewer", email="viewer@example.com", hashed_password=get_password_hash("viewer-password-123"), role="viewer"))
            await db.commit()

        self.admin_headers = {"Authorization": "Bearer " + create_access_token("admin")}
        self.viewer_headers = {"Authorization": "Bearer " + create_access_token("viewer")}

    async def asyncTearDown(self):
        await self.client.aclose()
        await engine.dispose()

    def test_bundled_agent_matches_canonical_agent(self):
        root = Path(__file__).resolve().parents[2]
        canonical = (root / "agent" / "agent.py").read_bytes()
        bundled = (root / "backend" / "app" / "agent_assets" / "agent.py").read_bytes()
        self.assertEqual(canonical, bundled)

    async def test_viewer_forbidden_on_onboarding_endpoints(self):
        probe = await self.client.post("/onboarding/ssh/probe", json={"ip_address": "127.0.0.1"}, headers=self.viewer_headers)
        self.assertEqual(probe.status_code, 403)

        provision = await self.client.post(
            "/onboarding/ssh/provision",
            json={
                "name": "vm-test",
                "ip_address": "127.0.0.1",
                "ssh_port": 22,
                "ssh_username": "ubuntu",
                "ssh_password": "secret",
                "trusted_public_key": "ssh-ed25519 AAAA",
            },
            headers=self.viewer_headers,
        )
        self.assertEqual(provision.status_code, 403)

        created = await self.client.post("/servers", json={"name": "vm-1", "ip_address": "10.0.0.5"}, headers=self.admin_headers)
        self.assertEqual(created.status_code, 201)
        enroll = await self.client.post(
            f"/onboarding/servers/{created.json()['id']}/enroll-token",
            json={},
            headers=self.viewer_headers,
        )
        self.assertEqual(enroll.status_code, 403)

    async def test_ssh_probe_and_provision_lifecycle(self):
        host = "127.0.0.1"
        host_key = asyncssh.generate_private_key("ssh-ed25519")
        other_key = asyncssh.generate_private_key("ssh-ed25519")
        should_fail_install = {"value": False}
        captured_commands: list[str] = []

        async def handle_process(process):
            cmd = process.command or ""
            captured_commands.append(cmd)
            if "stage.sh" in cmd:
                await process.stdin.read()
                process.exit(0)
            elif cmd.strip() == "id -u":
                process.stdout.write("0\n")
                process.exit(0)
            elif "install.sh" in cmd and "rm -rf" not in cmd:
                if should_fail_install["value"]:
                    process.stderr.write("install failed\n")
                    process.exit(1)
                else:
                    process.stdout.write("MODE=systemd\nTELEMETRY=ok\n")
                    process.exit(0)
            else:
                process.exit(0)

        real_get_key = asyncssh.get_server_host_key
        real_connect = asyncssh.connect

        async with asyncssh.listen(
            host,
            0,
            server_factory=LocalProvisionSSH,
            server_host_keys=[host_key],
            process_factory=handle_process,
        ) as listener:
            listen_port = listener.get_port()

            async def local_get_key(address, port=22, **kwargs):
                self.assertEqual(port, 22)
                return await real_get_key(address, listen_port, **kwargs)

            def local_connect(address, **options):
                self.assertEqual(options.pop("port"), 22)
                return real_connect(address, port=listen_port, **options)

            with tempfile.TemporaryDirectory() as directory, \
                 patch.object(terminal, "host_directory", Path(directory)), \
                 patch.object(asyncssh, "get_server_host_key", side_effect=local_get_key), \
                 patch.object(asyncssh, "connect", side_effect=local_connect):

                # 1. Probe host key
                probe_res = await self.client.post(
                    "/onboarding/ssh/probe",
                    json={"ip_address": host, "ssh_port": 22},
                    headers=self.admin_headers,
                )
                self.assertEqual(probe_res.status_code, 200)
                probe_data = probe_res.json()
                self.assertEqual(probe_data["algorithm"], "ssh-ed25519")
                self.assertTrue(probe_data["fingerprint_sha256"].startswith("SHA256:"))

                # 2. Mismatched trusted_public_key returns 409 and leaves no orphan server
                wrong_key_pub = other_key.export_public_key("openssh").decode().strip()
                mismatch_res = await self.client.post(
                    "/onboarding/ssh/provision",
                    json={
                        "name": "vm-mismatch",
                        "ip_address": host,
                        "ssh_port": 22,
                        "ssh_username": "ubuntu",
                        "ssh_password": "ssh-pass-123",
                        "trusted_public_key": wrong_key_pub,
                        "api_base_url": "http://127.0.0.1:8000/api/v1",
                    },
                    headers=self.admin_headers,
                )
                self.assertEqual(mismatch_res.status_code, 409)

                # 3. Wrong SSH password returns 400 (NEVER 401!) and leaves no orphan server
                bad_pw_res = await self.client.post(
                    "/onboarding/ssh/provision",
                    json={
                        "name": "vm-badpw",
                        "ip_address": host,
                        "ssh_port": 22,
                        "ssh_username": "ubuntu",
                        "ssh_password": "wrong-password",
                        "trusted_public_key": probe_data["public_key"],
                        "api_base_url": "http://127.0.0.1:8000/api/v1",
                    },
                    headers=self.admin_headers,
                )
                self.assertEqual(bad_pw_res.status_code, 400)

                # 4. Failed install rolls back newly created Server row and returns 502
                should_fail_install["value"] = True
                fail_install_res = await self.client.post(
                    "/onboarding/ssh/provision",
                    json={
                        "name": "vm-fail-install",
                        "ip_address": host,
                        "ssh_port": 22,
                        "ssh_username": "ubuntu",
                        "ssh_password": "ssh-pass-123",
                        "trusted_public_key": probe_data["public_key"],
                        "api_base_url": "http://127.0.0.1:8000/api/v1",
                    },
                    headers=self.admin_headers,
                )
                self.assertEqual(fail_install_res.status_code, 502)

                async with AsyncSessionLocal() as db:
                    self.assertEqual((await db.execute(select(Server))).scalars().all(), [])

                # 5. Successful provisioning creates Server + writes terminal-hosts/<id> pin
                should_fail_install["value"] = False
                ok_res = await self.client.post(
                    "/onboarding/ssh/provision",
                    json={
                        "name": "vm-ready",
                        "ip_address": host,
                        "ssh_port": 22,
                        "ssh_username": "ubuntu",
                        "ssh_password": "ssh-pass-123",
                        "trusted_public_key": probe_data["public_key"],
                        "api_base_url": "http://127.0.0.1:8000/api/v1",
                    },
                    headers=self.admin_headers,
                )
                self.assertEqual(ok_res.status_code, 200)
                ok_data = ok_res.json()
                self.assertEqual(ok_data["service_mode"], "systemd")
                self.assertTrue(ok_data["telemetry_verified"])
                self.assertTrue(ok_data["ssh_host_pinned"])
                self.assertTrue(ok_data["server"]["ssh_host_pinned"])

                server_id = ok_data["server"]["id"]
                pin_file = Path(directory) / server_id
                self.assertTrue(pin_file.is_file())
                fields = pin_file.read_text(encoding="utf-8").strip().split()
                self.assertEqual(fields[0], host)
                imported = asyncssh.import_public_key(" ".join(fields[1:3]))
                self.assertEqual(imported.get_fingerprint("sha256"), probe_data["fingerprint_sha256"])

                # Deleting server cleans up pin file
                del_res = await self.client.delete(f"/servers/{server_id}", headers=self.admin_headers)
                self.assertEqual(del_res.status_code, 204)
                self.assertFalse(pin_file.exists())

    async def test_one_line_installer_single_use_and_ssh_pin(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(terminal, "host_directory", Path(directory)):
            srv_res = await self.client.post(
                "/servers",
                json={"name": "vm-nat", "ip_address": "10.20.30.40"},
                headers=self.admin_headers,
            )
            self.assertEqual(srv_res.status_code, 201)
            srv_data = srv_res.json()
            server_id = srv_data["id"]
            server_key = srv_data["api_key"]

            # Generate enroll token with loopback warning check
            enroll_res = await self.client.post(
                f"/onboarding/servers/{server_id}/enroll-token",
                json={"api_base_url": "http://127.0.0.1:8000/api/v1"},
                headers=self.admin_headers,
            )
            self.assertEqual(enroll_res.status_code, 200)
            self.assertTrue(enroll_res.json()["is_loopback_warning"])

            # Generate enroll token with public URL -> linux.sh
            enroll_pub = await self.client.post(
                f"/onboarding/servers/{server_id}/enroll-token",
                json={"api_base_url": "https://api.netpulse.test/api/v1"},
                headers=self.admin_headers,
            )
            self.assertEqual(enroll_pub.status_code, 200)
            pub_data = enroll_pub.json()
            self.assertFalse(pub_data["is_loopback_warning"])
            token_match = re.search(r"X-Enroll-Token:\s*([A-Za-z0-9_-]+)", pub_data["linux_command"])
            self.assertIsNotNone(token_match)
            enroll_token = token_match.group(1)

            linux_res = await self.client.get(
                "/onboarding/install/linux.sh",
                headers={"X-Enroll-Token": enroll_token},
            )
            self.assertEqual(linux_res.status_code, 200)
            script = linux_res.text

            # Verify embedded base64 config.json
            b64_matches = re.findall(r"printf '%s' '([A-Za-z0-9+/=]+)' \| base64 -d", script)
            self.assertGreaterEqual(len(b64_matches), 2)
            decoded_cfg = json.loads(base64.b64decode(b64_matches[1]).decode("utf-8"))
            self.assertEqual(decoded_cfg["api_url"], "https://api.netpulse.test/api/v1/ingest")
            self.assertEqual(decoded_cfg["server_key"], server_key)

            # Replay must fail with 403
            replay_res = await self.client.get(
                "/onboarding/install/linux.sh",
                headers={"X-Enroll-Token": enroll_token},
            )
            self.assertEqual(replay_res.status_code, 403)

            # Extract pin token and register SSH host key once
            pin_match = re.search(r'PIN_TOKEN="([^"]+)"', script)
            self.assertIsNotNone(pin_match)
            pin_token = pin_match.group(1)
            vm_key = asyncssh.generate_private_key("ssh-ed25519").export_public_key("openssh").decode().strip()

            pin_res = await self.client.post(
                "/onboarding/install/register-ssh-host-key",
                json={"public_key": vm_key},
                headers={"X-Pin-Token": pin_token},
            )
            self.assertEqual(pin_res.status_code, 200)
            self.assertTrue((Path(directory) / server_id).is_file())

            # Pin token replay must fail with 403
            pin_replay = await self.client.post(
                "/onboarding/install/register-ssh-host-key",
                json={"public_key": vm_key},
                headers={"X-Pin-Token": pin_token},
            )
            self.assertEqual(pin_replay.status_code, 403)

            # Second enroll token -> windows.ps1 (should NOT include PIN_TOKEN now that server is pinned)
            enroll_win = await self.client.post(
                f"/onboarding/servers/{server_id}/enroll-token",
                json={"api_base_url": "https://api.netpulse.test/api/v1"},
                headers=self.admin_headers,
            )
            win_match = re.search(r'"X-Enroll-Token"="([^"]+)"', enroll_win.json()["windows_command"])
            self.assertIsNotNone(win_match)
            win_res = await self.client.get(
                "/onboarding/install/windows.ps1",
                headers={"X-Enroll-Token": win_match.group(1)},
            )
            self.assertEqual(win_res.status_code, 200)
            self.assertNotIn("X-Pin-Token", win_res.text)
            win_b64 = re.findall(r"FromBase64String\('([A-Za-z0-9+/=]+)'\)", win_res.text)
            self.assertEqual(len(win_b64), 2)
            win_cfg = json.loads(base64.b64decode(win_b64[1]).decode("utf-8"))
            self.assertEqual(win_cfg["server_key"], server_key)

            # A pin token issued before pinning cannot overwrite an existing pin file (409)
            (Path(directory) / server_id).unlink()
            enroll_3 = await self.client.post(
                f"/onboarding/servers/{server_id}/enroll-token",
                json={"api_base_url": "https://api.netpulse.test/api/v1"},
                headers=self.admin_headers,
            )
            tok_3 = re.search(r"X-Enroll-Token:\s*([A-Za-z0-9_-]+)", enroll_3.json()["linux_command"]).group(1)
            linux_3 = await self.client.get("/onboarding/install/linux.sh", headers={"X-Enroll-Token": tok_3})
            pin_tok_3 = re.search(r'PIN_TOKEN="([^"]+)"', linux_3.text).group(1)
            (Path(directory) / server_id).write_text("10.20.30.40 " + vm_key + "\n", encoding="utf-8")
            overwrite_res = await self.client.post(
                "/onboarding/install/register-ssh-host-key",
                json={"public_key": vm_key},
                headers={"X-Pin-Token": pin_tok_3},
            )
            self.assertEqual(overwrite_res.status_code, 409)


if __name__ == "__main__":
    unittest.main()
