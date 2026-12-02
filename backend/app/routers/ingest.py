from datetime import datetime, timezone
from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import verify_server_key
from app.database import get_db
from app.models.alert import AlertLog
from app.models.metric import ServerMetric
from app.models.server import Server
from app.schemas.metric import IngestPayload, IngestResponse
from app.services.notifier import notify_all

router = APIRouter(prefix="/ingest", tags=["Ingest"])


async def update_threshold_alert(db: AsyncSession, server: Server, alert_type: str,
                                 is_over_limit: bool, value: float, threshold: float,
                                 now: datetime) -> None:
    """Create one active alert per type and resolve it when the metric recovers."""
    result = await db.execute(
        select(AlertLog)
        .where(AlertLog.server_id == server.id, AlertLog.alert_type == alert_type)
        .where(AlertLog.severity != "RESOLVED")
        .order_by(AlertLog.triggered_at.desc())
    )
    active_alerts = result.scalars().all()

    if is_over_limit and not active_alerts:
        label = {"HIGH_CPU": "CPU", "HIGH_RAM": "RAM", "HIGH_DISK": "DISK"}.get(alert_type, alert_type)
        msg = (
            f"⚠️ *[ALERT] HIGH {label} USAGE*\n\n"
            f"• *Server:* `{server.name}`\n"
            f"• *{label}:* `{value:.1f}%` (Batas: {threshold}%)\n"
            f"• *Waktu:* `{now.strftime('%Y-%m-%d %H:%M:%S UTC')}`"
        )
        db.add(AlertLog(server_id=server.id, alert_type=alert_type,
                        severity="WARNING", message=msg))
        await notify_all(msg)
    elif not is_over_limit and active_alerts:
        for alert in active_alerts:
            alert.severity = "RESOLVED"
            alert.resolved_at = now
        msg = (
            f"✅ *[RECOVERED] {alert_type.replace('_', ' ')}*\n\n"
            f"• *Server:* `{server.name}`\n"
            f"• *Nilai saat pulih:* `{value:.1f}%` (Batas: {threshold}%)\n"
            f"• *Waktu:* `{now.strftime('%Y-%m-%d %H:%M:%S UTC')}`"
        )
        await notify_all(msg)


@router.post("", response_model=IngestResponse, status_code=status.HTTP_200_OK)
async def ingest_metrics(
    payload: IngestPayload,
    server: Server = Depends(verify_server_key),
    db: AsyncSession = Depends(get_db),
):
    """
    Endpoint telemetri cepat yang ditembak berkala (10 detik) oleh Monitoring Agent.
    Memeriksa header 'X-Server-Key', mengupdate status server, menyimpan metrik,
    serta mengevaluasi threshold CPU & RAM.
    """
    now = datetime.now(timezone.utc)
    if payload.timestamp:
        metric_time = datetime.fromtimestamp(payload.timestamp, tz=timezone.utc)
    else:
        metric_time = now

    cpu_pct = payload.metrics.cpu.percent
    ram_pct = payload.metrics.memory.percent
    disk_pct = payload.metrics.disk.percent if payload.metrics.disk else None

    # Update heartbeat & status server
    server.last_seen_at = now
    if (cpu_pct >= server.cpu_threshold or ram_pct >= server.ram_threshold
            or (disk_pct is not None and disk_pct >= server.disk_threshold)):
        server.status = "WARNING"
    else:
        server.status = "ONLINE"

    # Insert metrik ke tabel server_metrics
    metric_record = ServerMetric(
        time=metric_time,
        server_id=server.id,
        cpu_percent=cpu_pct,
        cpu_cores=payload.metrics.cpu.cores,
        ram_percent=ram_pct,
        ram_used_bytes=payload.metrics.memory.used_bytes,
        ram_total_bytes=payload.metrics.memory.total_bytes,
        disk_percent=disk_pct,
        disk_used_bytes=payload.metrics.disk.used_bytes if payload.metrics.disk else None,
        disk_total_bytes=payload.metrics.disk.total_bytes if payload.metrics.disk else None,
        disk_read_bytes_per_sec=payload.metrics.disk_io.read_bytes_per_sec if payload.metrics.disk_io else None,
        disk_write_bytes_per_sec=payload.metrics.disk_io.write_bytes_per_sec if payload.metrics.disk_io else None,
        network_sent_bytes_per_sec=payload.metrics.network.sent_bytes_per_sec if payload.metrics.network else None,
        network_recv_bytes_per_sec=payload.metrics.network.recv_bytes_per_sec if payload.metrics.network else None,
        uptime_seconds=payload.metrics.uptime_seconds,
        load_1m=payload.metrics.load_average.one_minute if payload.metrics.load_average else None,
        load_5m=payload.metrics.load_average.five_minutes if payload.metrics.load_average else None,
        load_15m=payload.metrics.load_average.fifteen_minutes if payload.metrics.load_average else None,
    )
    db.add(metric_record)

    await update_threshold_alert(db, server, "HIGH_CPU",
                                 cpu_pct >= server.cpu_threshold,
                                 cpu_pct, server.cpu_threshold, now)
    await update_threshold_alert(db, server, "HIGH_RAM",
                                 ram_pct >= server.ram_threshold,
                                 ram_pct, server.ram_threshold, now)
    if disk_pct is not None:
        await update_threshold_alert(db, server, "HIGH_DISK",
                                     disk_pct >= server.disk_threshold,
                                     disk_pct, server.disk_threshold, now)

    await db.commit()

    return IngestResponse(status="success", received_at=now)
