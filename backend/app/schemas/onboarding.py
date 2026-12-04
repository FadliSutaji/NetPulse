from datetime import datetime
from typing import Optional
from uuid import UUID
from pydantic import BaseModel, Field

from app.schemas.server import ServerResponse


class SSHProbeRequest(BaseModel):
    ip_address: str = Field(min_length=1, max_length=45)
    ssh_port: int = Field(22, ge=1, le=65535)


class SSHProbeResponse(BaseModel):
    ip_address: str
    ssh_port: int
    algorithm: str
    fingerprint_sha256: str
    public_key: str


class SSHProvisionRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    ip_address: str = Field(min_length=1, max_length=45)
    ssh_port: int = Field(22, ge=1, le=65535)
    ssh_username: str = Field(min_length=1, max_length=128)
    ssh_password: str = Field(min_length=1, max_length=1024)
    trusted_public_key: str = Field(min_length=10, max_length=4096)
    api_base_url: Optional[str] = None
    interval_seconds: int = Field(10, ge=5, le=3600)
    cpu_threshold: float = Field(85.0, ge=1, le=100)
    ram_threshold: float = Field(90.0, ge=1, le=100)
    disk_threshold: float = Field(90.0, ge=1, le=100)
    server_id: Optional[UUID] = None


class SSHProvisionResponse(BaseModel):
    server: ServerResponse
    service_mode: str
    ssh_host_pinned: bool
    telemetry_verified: bool
    ingest_url: str


class EnrollTokenCreateRequest(BaseModel):
    api_base_url: Optional[str] = None


class EnrollCommandResponse(BaseModel):
    server_id: UUID
    expires_at: datetime
    ingest_url: str
    linux_command: str
    windows_command: str
    is_loopback_warning: bool


class RegisterSSHHostKeyRequest(BaseModel):
    public_key: str = Field(min_length=10, max_length=4096)
