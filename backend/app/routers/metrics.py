import asyncio
from datetime import datetime, timedelta, timezone
from typing import Optional
import httpx
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.deps import get_current_user
from app.database import get_db
from app.models.metric import ServerMetric
from app.models.server import Server
from app.models.user import User
from app.schemas.metric import MetricHistoryResponse, MetricPoint

router = APIRouter(prefix="/metrics", tags=["Metrics"])


@router.get("/services")
async def get_service_probes(_: User = Depends(get_current_user)):
    """Return Blackbox Exporter probe status and latency from Prometheus."""
    prometheus_url = settings.PROMETHEUS_URL.rstrip("/")
    selector = '{job=~"layanan_.*"}'
    queries = {
        "success": f"probe_success{selector}",
        "duration": f"probe_duration_seconds{selector}",
    }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            responses = await asyncio.gather(*(
                client.get(f"{prometheus_url}/api/v1/query", params={"query": query})
                for query in queries.values()
            ))
        results = {}
        for metric_name, response in zip(queries, responses):
            response.raise_for_status()
            payload = response.json()
            if payload.get("status") != "success":
                raise ValueError("Prometheus returned a failed query")
            results[metric_name] = payload["data"]["result"]
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Prometheus belum dapat menyediakan status layanan.",
        ) from exc

    services = {}
    for sample in results["success"]:
        labels = sample.get("metric", {})
        job = labels.get("job", "unknown")
        target = labels.get("instance", "unknown")
        key = (job, target)
        try:
            success = float(sample["value"][1]) == 1.0
            timestamp = float(sample["value"][0])
        except (IndexError, TypeError, ValueError):
            continue
        services[key] = {
            "job": job,
            "service": labels.get("service") or job,
            "target": target,
            "status": "UP" if success else "DOWN",
            "probe_success": success,
            "duration_seconds": None,
            "last_probe_at": timestamp,
        }

    for sample in results["duration"]:
        labels = sample.get("metric", {})
        key = (labels.get("job", "unknown"), labels.get("instance", "unknown"))
        if key not in services:
            continue
        try:
            services[key]["duration_seconds"] = max(0.0, float(sample["value"][1]))
        except (IndexError, TypeError, ValueError):
            continue

    service_list = sorted(services.values(), key=lambda item: (item["service"], item["target"]))
    return {"source": "prometheus", "count": len(service_list), "services": service_list}


@router.get("/snmp/interfaces")
async def get_snmp_interfaces(_: User = Depends(get_current_user)):
    """Return interface status and traffic rates scraped by local Prometheus."""
    prometheus_url = settings.PROMETHEUS_URL.rstrip("/")
    queries = {
        "admin": 'ifAdminStatus{job="snmp_vps"}',
        "oper": 'ifOperStatus{job="snmp_vps"}',
        "rx": 'rate(ifHCInOctets{job="snmp_vps"}[5m])',
        "tx": 'rate(ifHCOutOctets{job="snmp_vps"}[5m])',
    }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            responses = await asyncio.gather(*(
                client.get(f"{prometheus_url}/api/v1/query", params={"query": query})
                for query in queries.values()
            ))
        results = []
        for response in responses:
            response.raise_for_status()
            payload = response.json()
            if payload.get("status") != "success":
                raise ValueError("Prometheus returned a failed query")
            results.append(payload["data"]["result"])
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Prometheus belum dapat menyediakan metrik SNMP.",
        ) from exc

    interfaces = {}
    for metric_name, samples in zip(queries, results):
        for sample in samples:
            labels = sample.get("metric", {})
            key = labels.get("ifIndex") or labels.get("ifName") or labels.get("instance")
            if not key:
                continue
            item = interfaces.setdefault(key, {
                "if_index": labels.get("ifIndex"),
                "name": labels.get("ifName") or labels.get("ifDescr") or key,
                "description": labels.get("ifDescr") or "",
                "alias": labels.get("ifAlias") or "",
                "admin_status": None,
                "oper_status": None,
                "rx_bytes_per_second": None,
                "tx_bytes_per_second": None,
            })
            try:
                value = float(sample["value"][1])
            except (IndexError, TypeError, ValueError):
                continue
            if metric_name == "admin":
                item["admin_status"] = int(value)
            elif metric_name == "oper":
                item["oper_status"] = int(value)
            elif metric_name == "rx":
                item["rx_bytes_per_second"] = max(0.0, value)
            elif metric_name == "tx":
                item["tx_bytes_per_second"] = max(0.0, value)

    return {"source": "prometheus", "count": len(interfaces), "interfaces": list(interfaces.values())}


@router.get("/{server_id}/latest", response_model=MetricPoint)
async def get_latest_metric(
    server_id: UUID,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Mengambil 1 data metrik paling mutakhir untuk kartu widget realtime dashboard."""
    query = (
        select(ServerMetric)
        .where(ServerMetric.server_id == server_id)
        .order_by(ServerMetric.time.desc())
        .limit(1)
    )
    result = await db.execute(query)
    latest = result.scalar_one_or_none()
    if not latest:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Belum ada data metrik untuk server ini",
        )
    return latest


@router.get("/{server_id}/history", response_model=MetricHistoryResponse)
async def get_metric_history(
    server_id: UUID,
    minutes: int = Query(60, ge=5, le=1440, description="Rentang histori dalam menit"),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """
    Mengambil deret waktu histori metrik dari TimescaleDB untuk grafik frontend (Recharts).
    Default 60 menit terakhir.
    """
    # Verifikasi server ada
    server_check = await db.execute(select(Server).where(Server.id == server_id))
    if not server_check.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Server tidak ditemukan",
        )

    since = datetime.now(timezone.utc) - timedelta(minutes=minutes)
    query = (
        select(ServerMetric)
        .where(ServerMetric.server_id == server_id, ServerMetric.time >= since)
        .order_by(ServerMetric.time.asc())
    )
    result = await db.execute(query)
    data = result.scalars().all()

    return MetricHistoryResponse(server_id=server_id, count=len(data), data=data)
