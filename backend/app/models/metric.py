from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, Float, Integer, BigInteger, ForeignKey, Uuid

from app.database import Base


class ServerMetric(Base):
    """
    Model Hypertable TimescaleDB untuk histori metrik server.
    Tabel ini dipartisi berdasarkan kolom 'time'.
    """
    __tablename__ = "server_metrics"

    time = Column(DateTime(timezone=True), primary_key=True, default=lambda: datetime.now(timezone.utc), index=True)
    server_id = Column(Uuid(as_uuid=True), ForeignKey("servers.id", ondelete="CASCADE"), primary_key=True, index=True)

    # Metrik CPU
    cpu_percent = Column(Float, nullable=False)
    cpu_cores = Column(Integer, nullable=False, default=1)

    # Metrik RAM
    ram_percent = Column(Float, nullable=False)
    ram_used_bytes = Column(BigInteger, nullable=False)
    ram_total_bytes = Column(BigInteger, nullable=False)

    # Nullable so old agent payloads and historical rows remain compatible.
    disk_percent = Column(Float, nullable=True)
    disk_used_bytes = Column(BigInteger, nullable=True)
    disk_total_bytes = Column(BigInteger, nullable=True)
    disk_read_bytes_per_sec = Column(Float, nullable=True)
    disk_write_bytes_per_sec = Column(Float, nullable=True)
    network_sent_bytes_per_sec = Column(Float, nullable=True)
    network_recv_bytes_per_sec = Column(Float, nullable=True)
    uptime_seconds = Column(Float, nullable=True)
    load_1m = Column(Float, nullable=True)
    load_5m = Column(Float, nullable=True)
    load_15m = Column(Float, nullable=True)
