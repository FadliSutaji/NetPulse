from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import get_current_user, require_admin
from app.core.security import generate_server_api_key
from app.database import get_db
from app.models.server import Server
from app.models.user import User
from app.routers import terminal
from app.schemas.server import ServerCreate, ServerResponse, ServerThresholdUpdate, ServerWithKeyResponse

router = APIRouter(prefix="/servers", tags=["Servers"])


def attach_ssh_pin_status(server: Server) -> Server:
    """Annotate whether the server already has a pinned SSH host key file."""
    server.ssh_host_pinned = bool(
        server.ip_address and (terminal.host_directory / str(server.id)).is_file()
    )
    return server


@router.get("", response_model=List[ServerResponse])
async def list_servers(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Menampilkan seluruh server yang terdaftar di NetPulse."""
    result = await db.execute(select(Server).order_by(Server.created_at.desc()))
    servers = result.scalars().all()
    return [attach_ssh_pin_status(srv) for srv in servers]


@router.post("", response_model=ServerWithKeyResponse, status_code=status.HTTP_201_CREATED)
async def create_server(
    server_in: ServerCreate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Mendaftarkan server baru dan menghasilkan X-Server-Key unik untuk agent."""
    new_server = Server(
        name=server_in.name,
        ip_address=server_in.ip_address,
        api_key=generate_server_api_key(),
        status="ONLINE",
        cpu_threshold=server_in.cpu_threshold,
        ram_threshold=server_in.ram_threshold,
        disk_threshold=server_in.disk_threshold,
    )
    db.add(new_server)
    await db.commit()
    await db.refresh(new_server)
    return attach_ssh_pin_status(new_server)


@router.patch("/{server_id}/thresholds", response_model=ServerResponse)
async def update_server_thresholds(
    server_id: UUID,
    thresholds: ServerThresholdUpdate,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Set per-server alert thresholds (percent values from 1 to 100)."""
    result = await db.execute(select(Server).where(Server.id == server_id))
    server = result.scalar_one_or_none()
    if not server:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Server tidak ditemukan")
    server.cpu_threshold = thresholds.cpu_threshold
    server.ram_threshold = thresholds.ram_threshold
    server.disk_threshold = thresholds.disk_threshold
    await db.commit()
    await db.refresh(server)
    return attach_ssh_pin_status(server)


@router.delete("/{server_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_server(
    server_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_admin),
):
    """Menghapus server dari sistem monitoring NetPulse."""
    result = await db.execute(select(Server).where(Server.id == server_id))
    server = result.scalar_one_or_none()
    if not server:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Server tidak ditemukan",
        )
    await db.delete(server)
    await db.commit()
    pin_path = terminal.host_directory / str(server_id)
    try:
        if pin_path.is_file():
            pin_path.unlink()
    except OSError:
        pass
    return None
