from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel
from uuid import UUID


class CpuMetricPayload(BaseModel):
    percent: float
    cores: int = 1


class MemoryMetricPayload(BaseModel):
    percent: float
    used_bytes: int
    total_bytes: int


class DiskMetricPayload(BaseModel):
    percent: float
    used_bytes: int
    total_bytes: int


class DiskIOMetricPayload(BaseModel):
    read_bytes_per_sec: float = 0
    write_bytes_per_sec: float = 0


class NetworkMetricPayload(BaseModel):
    sent_bytes_per_sec: float = 0
    recv_bytes_per_sec: float = 0


class LoadAveragePayload(BaseModel):
    one_minute: float
    five_minutes: float
    fifteen_minutes: float


class MetricsDataPayload(BaseModel):
    cpu: CpuMetricPayload
    memory: MemoryMetricPayload
    disk: Optional[DiskMetricPayload] = None
    disk_io: Optional[DiskIOMetricPayload] = None
    network: Optional[NetworkMetricPayload] = None
    uptime_seconds: Optional[float] = None
    load_average: Optional[LoadAveragePayload] = None


class IngestPayload(BaseModel):
    timestamp: Optional[float] = None
    metrics: MetricsDataPayload


class IngestResponse(BaseModel):
    status: str = "success"
    received_at: datetime


class MetricPoint(BaseModel):
    time: datetime
    cpu_percent: float
    cpu_cores: int
    ram_percent: float
    ram_used_bytes: int
    ram_total_bytes: int
    disk_percent: Optional[float] = None
    disk_used_bytes: Optional[int] = None
    disk_total_bytes: Optional[int] = None
    disk_read_bytes_per_sec: Optional[float] = None
    disk_write_bytes_per_sec: Optional[float] = None
    network_sent_bytes_per_sec: Optional[float] = None
    network_recv_bytes_per_sec: Optional[float] = None
    uptime_seconds: Optional[float] = None
    load_1m: Optional[float] = None
    load_5m: Optional[float] = None
    load_15m: Optional[float] = None

    class Config:
        from_attributes = True


class MetricHistoryResponse(BaseModel):
    server_id: UUID
    count: int
    data: List[MetricPoint]
