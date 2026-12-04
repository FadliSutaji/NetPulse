"""Admin SSH sessions to individually provisioned NetPulse server IDs."""
import asyncio
import ipaddress
import os
import time
from collections import defaultdict, deque
from pathlib import Path
from uuid import UUID

import asyncssh
from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
from jose import jwt
from starlette.websockets import WebSocketState

from app.core.deps import get_current_user, require_admin
from app.database import AsyncSessionLocal
from app.models.server import Server

def _default_host_directory() -> Path:
    configured = os.getenv("TERMINAL_HOSTS_DIR")
    if configured:
        return Path(configured)
    if os.name != "nt" and (Path("/etc/netpulse").exists() or Path(__file__).resolve().parents[2].name != "backend"):
        return Path("/etc/netpulse/terminal-hosts")
    return Path(__file__).resolve().parents[3] / "terminal-hosts"


router = APIRouter(prefix="/terminal")
active = defaultdict(int)
attempts = defaultdict(deque)
assets = Path(__file__).resolve().parent.parent / "terminal_ui"
host_directory = _default_host_directory()
vendor_assets = Path(os.getenv("TERMINAL_ASSETS_DIR", "/opt/netpulse-terminal"))


@router.get("/assets/{name}", include_in_schema=False)
async def terminal_asset(name: str):
    if name in {"index.html", "terminal.js", "terminal.css"}:
        path = assets / name
    elif name in {"xterm.js", "xterm.css", "addon-fit.js"}:
        path = vendor_assets / name
    else:
        raise HTTPException(404)
    if not path.is_file():
        raise HTTPException(503, "Build ulang image backend untuk memuat aset terminal.")
    return FileResponse(path, headers={
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' wss:; frame-ancestors 'self'; form-action 'none'",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    })


async def relay(ws, process, deadline):
    last_input = time.monotonic()

    async def keyboard():
        nonlocal last_input
        while True:
            message = await ws.receive_json()
            if message["type"] == "input":
                data = message["data"]
                if not isinstance(data, str) or len(data) > 65536:
                    raise ValueError()
                process.stdin.write(data)
                await process.stdin.drain()
                last_input = time.monotonic()
            elif message["type"] == "resize":
                cols, rows = int(message["cols"]), int(message["rows"])
                process.change_terminal_size(max(2, min(cols, 500)), max(1, min(rows, 200)))
            else:
                raise ValueError()

    async def screen():
        while True:
            data = await process.stdout.read(16384)
            if not data:
                return
            await ws.send_json({"type": "output", "data": data})

    async def lifetime():
        while time.time() < deadline and time.monotonic() - last_input < 900:
            await asyncio.sleep(1)

    tasks = [asyncio.create_task(job()) for job in (keyboard, screen, lifetime)]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


@router.websocket("/{server_id}")
async def terminal(ws: WebSocket, server_id: UUID):
    allowed_origins = {
        origin.strip().rstrip("/")
        for origin in os.getenv("TERMINAL_ORIGIN", "").split(",")
        if origin.strip().startswith("https://")
    }
    if ws.headers.get("origin") not in allowed_origins:
        await ws.close(code=1008)
        return
    await ws.accept()
    owner = None
    reason = "Sesi ditutup."
    try:
        auth = await asyncio.wait_for(ws.receive_json(), timeout=10)
        token = auth["token"]
        async with AsyncSessionLocal() as db:
            user = await get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db)
            await require_admin(user)
            server = await db.get(Server, server_id)
            if not server or not server.ip_address:
                raise HTTPException(404, "Server atau IP belum terdaftar.")
            host = str(ipaddress.ip_address(server.ip_address))
        deadline = int(jwt.get_unverified_claims(token)["exp"])  # verified by get_current_user above
        pins = host_directory / str(server_id)
        if not pins.is_file():
            raise HTTPException(403, "Host key VM ini belum didaftarkan.")
        # Pin one key to both the immutable registration ID and its provisioned IP.
        fields = pins.read_text().strip().split()
        if len(fields) < 3 or fields[0] != host:
            raise HTTPException(403, "IP VM berbeda dari konfigurasi SSH tepercaya.")
        key = asyncssh.import_public_key(" ".join(fields[1:3]))
        username = user.username
        recent = attempts[username]
        now = time.monotonic()
        while recent and recent[0] < now - 60:
            recent.popleft()
        if len(recent) >= 5 or active[username] >= 2:
            raise HTTPException(429, "Batas sesi tercapai. Coba lagi sebentar.")
        recent.append(now)
        active[username] += 1
        owner = username
        await ws.send_json({"type": "target", "host": host})
        login = await asyncio.wait_for(ws.receive_json(), timeout=min(90, max(0, deadline-time.time())))
        if not isinstance(login["username"], str) or not login["username"] or len(login["username"]) > 128:
            raise ValueError()
        if not isinstance(login["password"], str) or not 0 < len(login["password"]) <= 1024:
            raise ValueError()
        async with asyncssh.connect(host, port=22, username=login["username"], password=login.pop("password"),
                                    config=None, agent_path=None, client_keys=[], preferred_auth="password",
                                    known_hosts=([key], [], []), connect_timeout=12, login_timeout=12) as ssh:
            async with ssh.create_process(term_type="xterm-256color", stderr=asyncssh.STDOUT) as process:
                await ws.send_json({"type": "ready"})
                await relay(ws, process, deadline)
    except HTTPException as exc:
        reason = str(exc.detail)
    except asyncssh.HostKeyNotVerifiable:
        reason = "Host key SSH tidak cocok."
    except asyncssh.PermissionDenied:
        reason = "Login Ubuntu ditolak."
    except (OSError, asyncssh.Error, asyncio.TimeoutError):
        reason = "Sesi habis atau SSH VM tidak dapat dijangkau."
    except (ValueError, TypeError, KeyError):
        reason = "Data sesi tidak valid."
    except WebSocketDisconnect:
        return
    finally:
        if owner is not None:
            active[owner] -= 1
        if ws.client_state == WebSocketState.CONNECTED:
            try:
                await ws.close(reason=reason[:80])
            except (WebSocketDisconnect, RuntimeError, OSError):
                pass
