import logging
from typing import AsyncGenerator
from sqlalchemy import text, inspect
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import declarative_base

from app.config import settings

logger = logging.getLogger("NetPulse.Database")

is_sqlite = settings.DATABASE_URL.startswith("sqlite")

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    future=True,
    pool_pre_ping=not is_sqlite,
    connect_args={"check_same_thread": False} if is_sqlite else {},
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)

Base = declarative_base()


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


async def init_timescaledb():
    """Inisialisasi ekstensi TimescaleDB dan Hypertable untuk metrik (khusus PostgreSQL)."""
    if is_sqlite:
        logger.info("Mode Lokal (SQLite) aktif — melewati inisialisasi ekstensi TimescaleDB.")
        return

    async with engine.begin() as conn:
        try:
            # Aktifkan ekstensi timescaledb jika belum aktif
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;"))
            logger.info("TimescaleDB extension verified/enabled.")

            # Buat hypertable untuk server_metrics jika belum ada
            await conn.execute(
                text(
                    "SELECT create_hypertable('server_metrics', 'time', if_not_exists => TRUE);"
                )
            )
            logger.info("Hypertable 'server_metrics' verified/created.")
        except Exception as e:
            logger.warning(f"TimescaleDB hypertable initialization note: {e}")


async def migrate_additive_columns():
    """Add new nullable metric columns and per-server thresholds to old databases."""
    additions = {
        "servers": {
            "cpu_threshold": "FLOAT NOT NULL DEFAULT 85.0",
            "ram_threshold": "FLOAT NOT NULL DEFAULT 90.0",
            "disk_threshold": "FLOAT NOT NULL DEFAULT 90.0",
        },
        "server_metrics": {
            "disk_percent": "FLOAT",
            "disk_used_bytes": "BIGINT",
            "disk_total_bytes": "BIGINT",
            "disk_read_bytes_per_sec": "FLOAT",
            "disk_write_bytes_per_sec": "FLOAT",
            "network_sent_bytes_per_sec": "FLOAT",
            "network_recv_bytes_per_sec": "FLOAT",
            "uptime_seconds": "FLOAT",
            "load_1m": "FLOAT",
            "load_5m": "FLOAT",
            "load_15m": "FLOAT",
        },
    }
    async with engine.begin() as conn:
        for table_name, columns in additions.items():
            present = await conn.run_sync(
                lambda sync_conn, name=table_name: {
                    col["name"] for col in inspect(sync_conn).get_columns(name)
                }
            )
            for column_name, sql_type in columns.items():
                if column_name not in present:
                    await conn.execute(text(
                        f'ALTER TABLE "{table_name}" ADD COLUMN "{column_name}" {sql_type}'
                    ))
                    logger.info("Added database column %s.%s", table_name, column_name)
