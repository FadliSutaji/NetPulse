import asyncio
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

import asyncssh
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from fastapi.responses import PlainTextResponse
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import require_admin
from app.core.security import generate_server_api_key
from app.database import get_db
from app.models.enrollment import EnrollmentToken
from app.models.server import Server
from app.models.user import User
from app.routers import terminal
from app.routers.servers import attach_ssh_pin_status
from app.schemas.onboarding import (
    EnrollCommandResponse,
    EnrollTokenCreateRequest,
    RegisterSSHHostKeyRequest,
    SSHProbeRequest,
    SSHProbeResponse,
    SSHProvisionRequest,
    SSHProvisionResponse,
)
from app.services.onboarding import (
    deploy_agent_via_ssh,
    generate_raw_token,
    hash_token,
    is_loopback_ip,
    is_loopback_url,
    normalize_api_base_url,
    parse_openssh_public_key,
    probe_ssh_host_key,
    render_linux_install_script,
    render_windows_install_script,
    validate_target_ip,
    write_host_key_pin,
)

router = APIRouter(prefix="/onboarding", tags=["Onboarding"])

_ssh_attempts: dict[str, deque[float]] = defaultdict(deque)


def _check_rate_limit(username: str) -> None:
    now = time.monotonic()
    recent = _ssh_attempts[username]
    while recent and recent[0] < now - 60:
        recent.popleft()
    if len(recent) >= 10:
        raise HTTPException(status_code=429, detail="Terlalu banyak percobaan SSH. Coba lagi sebentar.")
    recent.append(now)


async def _consume_token(db: AsyncSession, raw_token: Optional[str], purpose: str) -> EnrollmentToken:
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Token onboarding tidak ditemukan.")
    now = datetime.now(timezone.utc)
    token_hash = hash_token(raw_token.strip())
    result = await db.execute(
        select(EnrollmentToken).where(
            EnrollmentToken.token_hash == token_hash,
            EnrollmentToken.purpose == purpose,
        )
    )
    record = result.scalar_one_or_none()
    if not record or record.used_at is not None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Token onboarding tidak valid atau sudah dipakai.")

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Token onboarding sudah kedaluwarsa.")

    claimed = await db.execute(
        update(EnrollmentToken)
        .where(EnrollmentToken.id == record.id, EnrollmentToken.used_at.is_(None))
        .values(used_at=now)
    )
    if claimed.rowcount != 1:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Token onboarding sudah dipakai.")
    await db.commit()
    return record


@router.post("/ssh/probe", response_model=SSHProbeResponse)
async def probe_ssh(
    payload: SSHProbeRequest,
    admin: User = Depends(require_admin),
):
    _check_rate_limit(admin.username)
    host = validate_target_ip(payload.ip_address)
    return await probe_ssh_host_key(host, payload.ssh_port)


@router.post("/ssh/provision", response_model=SSHProvisionResponse)
async def provision_via_ssh(
    payload: SSHProvisionRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
):
    _check_rate_limit(admin.username)
    host = validate_target_ip(payload.ip_address)
    base_url = normalize_api_base_url(payload.api_base_url, request)
    ingest_url = f"{base_url}/ingest"
    pinned_key, algo, b64 = parse_openssh_public_key(payload.trusted_public_key)

    existing_server: Optional[Server] = None
    if payload.server_id is not None:
        existing_server = await db.get(Server, payload.server_id)
        if not existing_server:
            raise HTTPException(status_code=404, detail="Server tidak ditemukan.")

    ssh_password = payload.ssh_password
    try:
        async with asyncssh.connect(
            host,
            port=payload.ssh_port,
            username=payload.ssh_username,
            password=ssh_password,
            config=None,
            agent_path=None,
            client_keys=[],
            preferred_auth="password",
            known_hosts=([pinned_key], [], []),
            connect_timeout=12,
            login_timeout=12,
        ) as ssh:
            created_new = existing_server is None
            if existing_server is not None:
                server = existing_server
                server.name = payload.name.strip()
                server.ip_address = host
                server.cpu_threshold = payload.cpu_threshold
                server.ram_threshold = payload.ram_threshold
                server.disk_threshold = payload.disk_threshold
                if not server.api_key:
                    server.api_key = generate_server_api_key()
                await db.commit()
                await db.refresh(server)
            else:
                server = Server(
                    name=payload.name.strip(),
                    ip_address=host,
                    api_key=generate_server_api_key(),
                    status="ONLINE",
                    cpu_threshold=payload.cpu_threshold,
                    ram_threshold=payload.ram_threshold,
                    disk_threshold=payload.disk_threshold,
                )
                db.add(server)
                await db.commit()
                await db.refresh(server)

            try:
                service_mode, telemetry_verified = await deploy_agent_via_ssh(
                    ssh,
                    ingest_url=ingest_url,
                    server_key=server.api_key,
                    interval_seconds=payload.interval_seconds,
                    ssh_password=ssh_password,
                )
            except HTTPException:
                if created_new:
                    await db.delete(server)
                    await db.commit()
                raise
            except (OSError, asyncssh.Error, asyncio.TimeoutError) as exc:
                if created_new:
                    await db.delete(server)
                    await db.commit()
                raise HTTPException(
                    status_code=502,
                    detail="Koneksi SSH berhasil, tetapi pemasangan agent di VM gagal.",
                ) from exc

            if payload.ssh_port == 22:
                write_host_key_pin(server.id, host, algo, b64, overwrite=True)
                ssh_host_pinned = True
            else:
                ssh_host_pinned = (terminal.host_directory / str(server.id)).is_file()

            attach_ssh_pin_status(server)
            return SSHProvisionResponse(
                server=server,
                service_mode=service_mode,
                ssh_host_pinned=ssh_host_pinned,
                telemetry_verified=telemetry_verified,
                ingest_url=ingest_url,
            )
    except HTTPException:
        raise
    except asyncssh.HostKeyNotVerifiable as exc:
        raise HTTPException(
            status_code=409,
            detail="Host key SSH berubah atau tidak cocok dengan konfirmasi.",
        ) from exc
    except asyncssh.PermissionDenied as exc:
        # Never return 401 here because the frontend treats 401 as an expired NetPulse JWT.
        raise HTTPException(
            status_code=400,
            detail="Username atau password SSH VM ditolak.",
        ) from exc
    except (OSError, asyncssh.Error, asyncio.TimeoutError) as exc:
        raise HTTPException(
            status_code=502,
            detail="Tidak dapat terhubung ke SSH VM target.",
        ) from exc


@router.post("/servers/{server_id}/enroll-token", response_model=EnrollCommandResponse)
async def create_enroll_token(
    server_id: UUID,
    payload: EnrollTokenCreateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    server = await db.get(Server, server_id)
    if not server:
        raise HTTPException(status_code=404, detail="Server tidak ditemukan.")

    base_url = normalize_api_base_url(payload.api_base_url, request)
    raw_token = generate_raw_token()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)

    record = EnrollmentToken(
        token_hash=hash_token(raw_token),
        purpose="install",
        server_id=server.id,
        api_base_url=base_url,
        expires_at=expires_at,
    )
    db.add(record)
    await db.commit()

    linux_command = f'curl -fsSL -H "X-Enroll-Token: {raw_token}" "{base_url}/onboarding/install/linux.sh" | sudo bash'
    windows_command = f'irm -Headers @{{"X-Enroll-Token"="{raw_token}"}} "{base_url}/onboarding/install/windows.ps1" | iex'
    loopback_warning = is_loopback_url(base_url) and not is_loopback_ip(server.ip_address)

    return EnrollCommandResponse(
        server_id=server.id,
        expires_at=expires_at,
        ingest_url=f"{base_url}/ingest",
        linux_command=linux_command,
        windows_command=windows_command,
        is_loopback_warning=loopback_warning,
    )


async def _prepare_installer_context(
    db: AsyncSession,
    raw_token: Optional[str],
) -> tuple[Server, str, str, str]:
    token_record = await _consume_token(db, raw_token, purpose="install")
    server = await db.get(Server, token_record.server_id)
    if not server:
        raise HTTPException(status_code=404, detail="Server tidak ditemukan.")

    pin_url = ""
    pin_token = ""
    if server.ip_address and not (terminal.host_directory / str(server.id)).is_file():
        pin_token = generate_raw_token()
        pin_record = EnrollmentToken(
            token_hash=hash_token(pin_token),
            purpose="pin_ssh",
            server_id=server.id,
            api_base_url=token_record.api_base_url,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
        db.add(pin_record)
        await db.commit()
        pin_url = f"{token_record.api_base_url}/onboarding/install/register-ssh-host-key"

    return server, f"{token_record.api_base_url}/ingest", pin_url, pin_token


@router.get("/install/linux.sh", include_in_schema=False)
async def get_linux_installer(
    x_enroll_token: Optional[str] = Header(default=None, alias="X-Enroll-Token"),
    db: AsyncSession = Depends(get_db),
):
    server, ingest_url, pin_url, pin_token = await _prepare_installer_context(db, x_enroll_token)
    script = render_linux_install_script(
        ingest_url=ingest_url,
        server_key=server.api_key,
        pin_url=pin_url,
        pin_token=pin_token,
    )
    return PlainTextResponse(script, media_type="text/x-shellscript", headers={"Cache-Control": "no-store"})


@router.get("/install/windows.ps1", include_in_schema=False)
async def get_windows_installer(
    x_enroll_token: Optional[str] = Header(default=None, alias="X-Enroll-Token"),
    db: AsyncSession = Depends(get_db),
):
    server, ingest_url, pin_url, pin_token = await _prepare_installer_context(db, x_enroll_token)
    script = render_windows_install_script(
        ingest_url=ingest_url,
        server_key=server.api_key,
        pin_url=pin_url,
        pin_token=pin_token,
    )
    return PlainTextResponse(script, media_type="text/plain", headers={"Cache-Control": "no-store"})


@router.post("/install/register-ssh-host-key", include_in_schema=False)
async def register_ssh_host_key(
    payload: RegisterSSHHostKeyRequest,
    x_pin_token: Optional[str] = Header(default=None, alias="X-Pin-Token"),
    db: AsyncSession = Depends(get_db),
):
    token_record = await _consume_token(db, x_pin_token, purpose="pin_ssh")
    server = await db.get(Server, token_record.server_id)
    if not server or not server.ip_address:
        raise HTTPException(status_code=400, detail="Server atau IP target tidak valid.")

    host = validate_target_ip(server.ip_address)
    _, algo, b64 = parse_openssh_public_key(payload.public_key)
    write_host_key_pin(server.id, host, algo, b64, overwrite=False)
    return {"status": "pinned", "server_id": str(server.id)}
