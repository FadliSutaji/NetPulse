#!/usr/bin/env python3
"""
NetPulse Monitoring Agent (Linux / MVP)
Mengumpulkan metrik performa CPU & RAM dan mengirimkannya secara berkala
ke endpoint ingest NetPulse Cloud.
"""

import json
import logging
import os
import sys
import time
import httpx
import psutil

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("NetPulseAgent")
_previous_io: dict[str, tuple[int, int, float]] = {}


def _counter_rates(name: str, read_total: int, write_total: int, now: float) -> tuple[float, float]:
    previous = _previous_io.get(name)
    _previous_io[name] = (read_total, write_total, now)
    if previous is None:
        return 0.0, 0.0
    old_read, old_write, old_time = previous
    elapsed = max(now - old_time, 0.001)
    return max(0, read_total - old_read) / elapsed, max(0, write_total - old_write) / elapsed


def load_config(config_path: str | None = None) -> dict:
    resolved_path = config_path or os.environ.get("NETPULSE_AGENT_CONFIG")
    if not resolved_path:
        if os.path.exists("config.json"):
            resolved_path = "config.json"
        else:
            resolved_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")

    if not os.path.exists(resolved_path):
        logger.error(f"Berkas konfigurasi '{resolved_path}' tidak ditemukan!")
        logger.info("Silakan salin 'config.json.example' menjadi 'config.json' dan isi API Key Anda.")
        sys.exit(1)

    with open(resolved_path, "r", encoding="utf-8") as f:
        return json.load(f)


def collect_metrics() -> dict:
    """Collect CPU, memory, disk, I/O, network, uptime, and load metrics."""
    cpu_percent = psutil.cpu_percent(interval=1)
    cpu_cores = psutil.cpu_count(logical=True) or 1
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage(os.path.abspath(os.sep))
    now = time.monotonic()

    disk_io = psutil.disk_io_counters()
    if disk_io:
        disk_read_rate, disk_write_rate = _counter_rates(
            "disk", disk_io.read_bytes, disk_io.write_bytes, now
        )
    else:
        disk_read_rate, disk_write_rate = 0.0, 0.0

    network_io = psutil.net_io_counters()
    if network_io:
        network_sent_rate, network_recv_rate = _counter_rates(
            "network", network_io.bytes_sent, network_io.bytes_recv, now
        )
    else:
        network_sent_rate, network_recv_rate = 0.0, 0.0

    try:
        load_average = psutil.getloadavg()
    except (AttributeError, OSError):
        load_average = (0.0, 0.0, 0.0)

    return {
        # Keep sub-second precision so two agents cannot collide on the time PK as easily.
        "timestamp": time.time(),
        "metrics": {
            "cpu": {
                "percent": float(cpu_percent),
                "cores": int(cpu_cores),
            },
            "memory": {
                "percent": float(mem.percent),
                "used_bytes": int(mem.used),
                "total_bytes": int(mem.total),
            },
            "disk": {
                "percent": float(disk.percent),
                "used_bytes": int(disk.used),
                "total_bytes": int(disk.total),
            },
            "disk_io": {
                "read_bytes_per_sec": disk_read_rate,
                "write_bytes_per_sec": disk_write_rate,
            },
            "network": {
                "sent_bytes_per_sec": network_sent_rate,
                "recv_bytes_per_sec": network_recv_rate,
            },
            "uptime_seconds": max(0.0, time.time() - psutil.boot_time()),
            "load_average": {
                "one_minute": float(load_average[0]),
                "five_minutes": float(load_average[1]),
                "fifteen_minutes": float(load_average[2]),
            },
        },
    }


def send_telemetry(client: httpx.Client, url: str, key: str, payload: dict) -> bool:
    headers = {
        "Content-Type": "application/json",
        "X-Server-Key": key,
    }
    try:
        response = client.post(url, json=payload, headers=headers, timeout=5.0)
        if response.status_code == 200:
            logger.info(
                f"Telemetri terkirim! CPU: {payload['metrics']['cpu']['percent']}% | "
                f"RAM: {payload['metrics']['memory']['percent']}%"
                f" | Disk: {payload['metrics'].get('disk', {}).get('percent', 0)}%"
            )
            return True
        else:
            logger.warning(f"Gagal mengirim data! Status: {response.status_code} - {response.text}")
            return False
    except httpx.RequestError as exc:
        logger.error(f"Koneksi gagal ke {url}: {exc}")
        return False


def main():
    logger.info("Memulai NetPulse Monitoring Agent...")
    config = load_config()
    run_once = "--once" in sys.argv[1:]

    api_url = config.get("api_url", "http://localhost:8000/api/v1/ingest")
    server_key = config.get("server_key", "")
    interval = config.get("interval_seconds", 10)

    if not server_key or server_key == "YOUR_SERVER_API_KEY_HERE":
        logger.error("Nilai 'server_key' belum diisi pada config.json!")
        sys.exit(1)

    logger.info(f"Target Ingestion URL : {api_url}")
    logger.info(f"Interval Pengiriman  : {interval} detik")

    with httpx.Client() as client:
        while True:
            try:
                data = collect_metrics()

                # Optional: override nilai CPU/RAM untuk tes alert (isi di config.json)
                if config.get("force_high_cpu") is not None:
                    data["metrics"]["cpu"]["percent"] = float(config["force_high_cpu"])
                if config.get("force_high_ram") is not None:
                    data["metrics"]["memory"]["percent"] = float(config["force_high_ram"])

                ok = send_telemetry(client, api_url, server_key, data)
                if run_once:
                    sys.exit(0 if ok else 1)
            except KeyboardInterrupt:
                logger.info("Agen dihentikan oleh pengguna.")
                break
            except Exception as e:
                logger.exception(f"Terjadi kesalahan tak terduga: {e}")
                if run_once:
                    sys.exit(1)

            time.sleep(interval)


if __name__ == "__main__":
    main()
