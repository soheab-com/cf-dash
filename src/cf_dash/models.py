from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from advanced_alchemy.base import BigIntAuditBase, orm_registry
from advanced_alchemy.types import DateTimeUTC, EncryptedString
from sqlalchemy import BigInteger, Boolean, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from .config import get_settings

__all__ = ["Change", "Connection", "DnsTemplate", "RecentPurge", "ZoneLink", "orm_registry"]


def _key() -> str:
    return get_settings().secret_key


class Connection(BigIntAuditBase):
    """One set of Cloudflare credentials (API token or OAuth), with a label the owner picks."""

    __tablename__ = "connection"

    kind: Mapped[Literal["token", "oauth"]] = mapped_column(String(10))
    label: Mapped[str] = mapped_column(String(200), default="")
    detail: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[str] = mapped_column(String(10), default="ok")
    error: Mapped[str] = mapped_column(String(500), default="")
    checked_at: Mapped[datetime | None] = mapped_column(DateTimeUTC(timezone=True), nullable=True)
    access_token: Mapped[str] = mapped_column(EncryptedString(key=_key))
    refresh_token: Mapped[str | None] = mapped_column(EncryptedString(key=_key), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTimeUTC(timezone=True), nullable=True)


class ZoneLink(BigIntAuditBase):
    """Which connection a zone belongs to, plus per-zone preferences."""

    __tablename__ = "zone_link"

    zone_id: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(255))
    account_id: Mapped[str] = mapped_column(String(32), default="")
    account_name: Mapped[str] = mapped_column(String(255), default="")
    connection_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("connection.id", ondelete="CASCADE"), index=True)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False)


class Change(BigIntAuditBase):
    """One change made through this app (web or MCP), for the audit log."""

    __tablename__ = "change"

    # Zone name, or "" for changes that aren't about one zone (connections, templates).
    zone: Mapped[str] = mapped_column(String(255), index=True)
    action: Mapped[str] = mapped_column(String(40), index=True)
    detail: Mapped[str] = mapped_column(String(2000))
    source: Mapped[str] = mapped_column(String(10), default="web")
    zone_id: Mapped[str] = mapped_column(String(32), default="", server_default="")
    # Label of the connection used, kept as text so the entry survives removing the connection.
    connection: Mapped[str] = mapped_column(String(100), default="", server_default="")


class DnsTemplate(BigIntAuditBase):
    """A named set of records to add to zones, with optional {domain} and {sub} placeholders."""

    __tablename__ = "dns_template"

    name: Mapped[str] = mapped_column(String(100), unique=True)
    description: Mapped[str] = mapped_column(String(500), default="")
    records: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)


class RecentPurge(BigIntAuditBase):
    """A purge input worth repeating: what kind and which values, per zone."""

    __tablename__ = "recent_purge"

    zone_id: Mapped[str] = mapped_column(String(32), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    values: Mapped[list[str]] = mapped_column(JSONB, default=list)
