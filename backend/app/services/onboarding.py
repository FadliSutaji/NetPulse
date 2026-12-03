import asyncio
import base64
import hashlib
import ipaddress
import json
import os
import re
import secrets
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit
from uuid import UUID

import asyncssh
from fastapi import HTTPException, Request

from app.config import settings
from app.routers import terminal
from app.schemas.onboarding import SSHProbeResponse

_AGENT_ASSET_PATH = Path(__file__).resolve().parent.parent / "agent_assets" / "agent.py"
_SAFE_URL_RE = re.compile(r"^[A-Za-z0-9:/._\[\]-]+$")


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_raw_token() -> str:
    return secrets.token_urlsafe(32)


def validate_target_ip(raw_ip: str) -> str:
    try:
        addr = ipaddress.ip_address(raw_ip.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Alamat IP target tidak valid.") from exc
    if addr.is_unspecified or addr.is_multicast:
        raise HTTPException(status_code=400, detail="Alamat IP target tidak valid untuk monitoring VM.")
    return str(addr)


def is_loopback_ip(raw_ip: Optional[str]) -> bool:
    if not raw_ip:
        return False
    try:
        return ipaddress.ip_address(raw_ip.strip()).is_loopback
    except ValueError:
        return False


def is_loopback_url(base_url: str) -> bool:
    hostname = (urlsplit(base_url).hostname or "").lower()
    if hostname in {"localhost", "127.0.0.1", "::1"}:
        return True
    try:
        return ipaddress.ip_address(hostname).is_loopback
    except ValueError:
        return False


def normalize_api_base_url(api_base_url: Optional[str], request: Request) -> str:
    raw = (api_base_url or os.getenv("PUBLIC_API_URL") or "").strip()
    if not raw:
        raw = str(request.base_url).rstrip("/") + settings.API_V1_STR
    raw = raw.rstrip("/")
    parsed = urlsplit(raw)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
        or parsed.query
        or parsed.fragment
        or not _SAFE_URL_RE.fullmatch(raw)
    ):
        raise HTTPException(status_code=400, detail="URL API backend tidak valid.")
    return raw


def parse_openssh_public_key(raw_key: str) -> tuple[asyncssh.SSHKey, str, str]:
    parts = raw_key.strip().split()
    if len(parts) < 2:
        raise HTTPException(status_code=400, detail="Format SSH public key tidak valid.")
    algo, b64 = parts[0], parts[1]
    try:
        key_obj = asyncssh.import_public_key(f"{algo} {b64}")
    except (ValueError, asyncssh.KeyImportError) as exc:
        raise HTTPException(status_code=400, detail="SSH public key tidak valid.") from exc
    return key_obj, algo, b64


def write_host_key_pin(server_id: UUID, host: str, algo: str, b64: str, overwrite: bool = True) -> Path:
    pin_dir = terminal.host_directory
    pin_dir.mkdir(parents=True, exist_ok=True)
    pin_path = pin_dir / str(server_id)
    if not overwrite and pin_path.exists():
        raise HTTPException(status_code=409, detail="Host key SSH server ini sudah terdaftar.")
    pin_path.write_text(f"{host} {algo} {b64}\n", encoding="utf-8")
    try:
        os.chmod(pin_path, 0o600)
    except OSError:
        pass
    return pin_path


async def probe_ssh_host_key(host: str, port: int) -> SSHProbeResponse:
    try:
        key = await asyncio.wait_for(
            asyncssh.get_server_host_key(host, port, config=None),
            timeout=8.0,
        )
    except (OSError, asyncssh.Error, asyncio.TimeoutError) as exc:
        raise HTTPException(status_code=502, detail="SSH VM tidak dapat dijangkau atau waktu habis.") from exc

    if key is None:
        raise HTTPException(status_code=502, detail="Gagal mengambil host key SSH dari server target.")

    openssh_line = key.export_public_key("openssh").decode("utf-8").strip()
    parts = openssh_line.split()
    if len(parts) < 2:
        raise HTTPException(status_code=502, detail="Format host key SSH dari server target tidak valid.")
    algo, b64 = parts[0], parts[1]
    return SSHProbeResponse(
        ip_address=host,
        ssh_port=port,
        algorithm=algo,
        fingerprint_sha256=key.get_fingerprint("sha256"),
        public_key=f"{algo} {b64}",
    )


def _encoded_agent_and_config(ingest_url: str, server_key: str, interval_seconds: int) -> tuple[str, str]:
    agent_bytes = _AGENT_ASSET_PATH.read_bytes()
    config_payload = {
        "api_url": ingest_url,
        "server_key": server_key,
        "interval_seconds": interval_seconds,
    }
    config_bytes = json.dumps(config_payload, indent=2).encode("utf-8")
    return (
        base64.b64encode(agent_bytes).decode("ascii"),
        base64.b64encode(config_bytes).decode("ascii"),
    )


def _build_linux_install_script(
    agent_b64: str,
    config_b64: str,
    pin_url: str = "",
    pin_token: str = "",
) -> str:
    pin_block = ""
    if pin_url and pin_token:
        pin_block = f"""
PIN_URL="{pin_url}"
PIN_TOKEN="{pin_token}"
for KEY_FILE in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  if [ -r "$KEY_FILE" ]; then
    "$INSTALL_DIR/venv/bin/python" - "$KEY_FILE" "$PIN_URL" "$PIN_TOKEN" <<'PYEOF' >/dev/null 2>&1 || true
import json, sys, urllib.request
key_file, pin_url, pin_token = sys.argv[1:4]
with open(key_file, "r", encoding="utf-8") as fh:
    pub = fh.read().strip()
if pub:
    data = json.dumps({{"public_key": pub}}).encode("utf-8")
    req = urllib.request.Request(
        pin_url,
        data=data,
        headers={{"Content-Type": "application/json", "X-Pin-Token": pin_token}},
        method="POST",
    )
    urllib.request.urlopen(req, timeout=8)
PYEOF
    break
  fi
done
"""

    return f"""#!/usr/bin/env bash
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  INSTALL_DIR="/opt/netpulse-agent"
else
  INSTALL_DIR="$HOME/.netpulse-agent"
fi

mkdir -p "$INSTALL_DIR"
chmod 755 "$INSTALL_DIR"

printf '%s' '{agent_b64}' | base64 -d > "$INSTALL_DIR/agent.py"
chmod 755 "$INSTALL_DIR/agent.py"
umask 077
printf '%s' '{config_b64}' | base64 -d > "$INSTALL_DIR/config.json"
chmod 600 "$INSTALL_DIR/config.json"
umask 022

if ! command -v python3 >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ] && command -v apt-get >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3 python3-venv python3-pip
  else
    echo "python3 tidak tersedia di VM target." >&2
    exit 1
  fi
fi

if ! python3 -m venv "$INSTALL_DIR/venv" >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ] && command -v apt-get >/dev/null 2>&1; then
    rm -rf "$INSTALL_DIR/venv"
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3 python3-venv python3-pip
    python3 -m venv "$INSTALL_DIR/venv"
  else
    echo "Gagal membuat Python venv (pasang python3-venv terlebih dahulu)." >&2
    exit 1
  fi
fi

"$INSTALL_DIR/venv/bin/pip" install --quiet --disable-pip-version-check "psutil>=5.9.8" "httpx>=0.27.0"

MODE="background"
if [ "$(id -u)" -eq 0 ] && [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
  cat > /etc/systemd/system/netpulse-agent.service <<EOF
[Unit]
Description=NetPulse Monitoring Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$INSTALL_DIR
ExecStart=$INSTALL_DIR/venv/bin/python $INSTALL_DIR/agent.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable netpulse-agent.service >/dev/null 2>&1 || true
  systemctl restart netpulse-agent.service
  MODE="systemd"
else
  if [ -f "$INSTALL_DIR/agent.pid" ]; then
    OLD_PID="$(cat "$INSTALL_DIR/agent.pid" 2>/dev/null || true)"
    if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
      kill "$OLD_PID" 2>/dev/null || true
    fi
  fi
  nohup "$INSTALL_DIR/venv/bin/python" "$INSTALL_DIR/agent.py" > "$INSTALL_DIR/agent.log" 2>&1 </dev/null &
  echo $! > "$INSTALL_DIR/agent.pid"
fi

echo "MODE=$MODE"
if "$INSTALL_DIR/venv/bin/python" "$INSTALL_DIR/agent.py" --once >/dev/null 2>&1; then
  echo "TELEMETRY=ok"
else
  echo "TELEMETRY=pending"
fi
{pin_block}
"""


async def deploy_agent_via_ssh(
    ssh: asyncssh.SSHClientConnection,
    ingest_url: str,
    server_key: str,
    interval_seconds: int,
    ssh_password: str,
) -> tuple[str, bool]:
    agent_b64, config_b64 = _encoded_agent_and_config(ingest_url, server_key, interval_seconds)
    install_script = _build_linux_install_script(agent_b64, config_b64)
    install_b64 = base64.b64encode(install_script.encode("utf-8")).decode("ascii")
    stage_script = (
        "#!/usr/bin/env bash\n"
        "set -euo pipefail\n"
        "umask 077\n"
        'mkdir -p "$HOME/.netpulse-stage"\n'
        f"printf '%s' '{install_b64}' | base64 -d > \"$HOME/.netpulse-stage/install.sh\"\n"
        'chmod 700 "$HOME/.netpulse-stage/install.sh"\n'
    )

    await ssh.run(
        'umask 077 && mkdir -p "$HOME/.netpulse-stage" && cat > "$HOME/.netpulse-stage/stage.sh" && bash "$HOME/.netpulse-stage/stage.sh"',
        input=stage_script,
        check=True,
        timeout=30,
    )

    try:
        uid_res = await ssh.run("id -u", check=True, timeout=10)
        if uid_res.stdout.strip() == "0":
            res = await ssh.run('bash "$HOME/.netpulse-stage/install.sh"', check=True, timeout=240)
        else:
            nopass = await ssh.run("sudo -n true", check=False, timeout=10)
            if nopass.exit_status == 0:
                res = await ssh.run('sudo -n bash "$HOME/.netpulse-stage/install.sh"', check=True, timeout=240)
            else:
                can_sudo = await ssh.run(
                    'sudo -S -p "" true',
                    input=ssh_password + "\n",
                    check=False,
                    timeout=10,
                )
                if can_sudo.exit_status == 0:
                    res = await ssh.run(
                        'sudo -S -p "" bash "$HOME/.netpulse-stage/install.sh"',
                        input=ssh_password + "\n",
                        check=True,
                        timeout=240,
                    )
                else:
                    res = await ssh.run('bash "$HOME/.netpulse-stage/install.sh"', check=True, timeout=240)
    finally:
        await ssh.run('rm -rf "$HOME/.netpulse-stage"', check=False, timeout=15)

    service_mode = "background"
    telemetry_verified = False
    for line in (res.stdout or "").splitlines():
        clean = line.strip()
        if clean.startswith("MODE="):
            service_mode = clean.split("=", 1)[1].strip() or "background"
        elif clean == "TELEMETRY=ok":
            telemetry_verified = True
    return service_mode, telemetry_verified


def render_linux_install_script(
    ingest_url: str,
    server_key: str,
    interval_seconds: int = 10,
    pin_url: str = "",
    pin_token: str = "",
) -> str:
    agent_b64, config_b64 = _encoded_agent_and_config(ingest_url, server_key, interval_seconds)
    return _build_linux_install_script(agent_b64, config_b64, pin_url=pin_url, pin_token=pin_token)


def render_windows_install_script(
    ingest_url: str,
    server_key: str,
    interval_seconds: int = 10,
    pin_url: str = "",
    pin_token: str = "",
) -> str:
    agent_b64, config_b64 = _encoded_agent_and_config(ingest_url, server_key, interval_seconds)
    pin_block = ""
    if pin_url and pin_token:
        pin_block = f"""
$PinUrl = "{pin_url}"
$PinToken = "{pin_token}"
foreach ($KeyName in @("ssh_host_ed25519_key.pub", "ssh_host_ecdsa_key.pub", "ssh_host_rsa_key.pub")) {{
    $KeyPath = Join-Path $env:ProgramData ("ssh\\" + $KeyName)
    if (Test-Path $KeyPath) {{
        try {{
            $PubKey = (Get-Content -Raw -Path $KeyPath).Trim()
            if ($PubKey) {{
                $Body = @{{ public_key = $PubKey }} | ConvertTo-Json -Compress
                Invoke-RestMethod -Method Post -Uri $PinUrl -Headers @{{ "X-Pin-Token" = $PinToken }} -ContentType "application/json" -Body $Body | Out-Null
            }}
        }} catch {{}}
        break
    }}
}}
"""

    return f"""$ErrorActionPreference = 'Stop'
$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$InstallDir = if ($IsAdmin) {{ Join-Path $env:ProgramData 'NetPulseAgent' }} else {{ Join-Path $env:LOCALAPPDATA 'NetPulseAgent' }}
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

[System.IO.File]::WriteAllBytes((Join-Path $InstallDir 'agent.py'), [System.Convert]::FromBase64String('{agent_b64}'))
[System.IO.File]::WriteAllBytes((Join-Path $InstallDir 'config.json'), [System.Convert]::FromBase64String('{config_b64}'))

$PyCmd = $null
$PyArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {{
    $PyCmd = 'py'
    $PyArgs = @('-3')
}} elseif (Get-Command python -ErrorAction SilentlyContinue) {{
    $PyCmd = 'python'
}} else {{
    throw 'Python 3 tidak ditemukan di sistem ini.'
}}

$VenvDir = Join-Path $InstallDir 'venv'
& $PyCmd @PyArgs -m venv $VenvDir
$VenvPy = Join-Path $VenvDir 'Scripts\\python.exe'
$VenvPyW = Join-Path $VenvDir 'Scripts\\pythonw.exe'
$VenvPip = Join-Path $VenvDir 'Scripts\\pip.exe'
& $VenvPip install --quiet --disable-pip-version-check "psutil>=5.9.8" "httpx>=0.27.0"

$AgentPy = Join-Path $InstallDir 'agent.py'
try {{
    $Action = New-ScheduledTaskAction -Execute $VenvPy -Argument "`"$AgentPy`"" -WorkingDirectory $InstallDir
    $Trigger = New-ScheduledTaskTrigger -AtStartup
    $Principal = if ($IsAdmin) {{ New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest }} else {{ New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive }}
    Stop-ScheduledTask -TaskName 'NetPulseAgent' -ErrorAction SilentlyContinue
    Register-ScheduledTask -TaskName 'NetPulseAgent' -Action $Action -Trigger $Trigger -Principal $Principal -Force | Out-Null
    Start-ScheduledTask -TaskName 'NetPulseAgent'
}} catch {{
    $BgExe = if (Test-Path $VenvPyW) {{ $VenvPyW }} else {{ $VenvPy }}
    Start-Process -FilePath $BgExe -ArgumentList "`"$AgentPy`"" -WorkingDirectory $InstallDir -WindowStyle Hidden
}}

try {{
    & $VenvPy $AgentPy --once | Out-Null
    Write-Output 'TELEMETRY=ok'
}} catch {{
    Write-Output 'TELEMETRY=pending'
}}
{pin_block}
"""
