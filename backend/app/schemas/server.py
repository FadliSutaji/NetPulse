from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field
from uuid import UUID


class ServerCreate(BaseModel):
    name: str
    ip_address: Optional[str] = None
    cpu_threshold: float = Field(85.0, ge=1, le=100)
    ram_threshold: float = Field(90.0, ge=1, le=100)
    disk_threshold: float = Field(90.0, ge=1, le=100)


class ServerThresholdUpdate(BaseModel):
    cpu_threshold: float = Field(ge=1, le=100)
    ram_threshold: float = Field(ge=1, le=100)
    disk_threshold: float = Field(ge=1, le=100)


class ServerResponse(BaseModel):
    id: UUID
    name: str
    ip_address: Optional[str] = None
    status: str
    cpu_threshold: float = 85.0
    ram_threshold: float = 90.0
    disk_threshold: float = 90.0
    ssh_host_pinned: bool = False
    last_seen_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


# Alias untuk backward-compatibility
class ServerWithKeyResponse(ServerResponse):
    api_key: str
