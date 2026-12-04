import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, String, Uuid

from app.database import Base


class EnrollmentToken(Base):
    """Single-use, short-lived token for one-line VM installer and initial SSH key pin."""

    __tablename__ = "enrollment_tokens"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    purpose = Column(String(32), nullable=False)  # "install" or "pin_ssh"
    server_id = Column(Uuid(as_uuid=True), ForeignKey("servers.id", ondelete="CASCADE"), nullable=False, index=True)
    api_base_url = Column(String(512), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
