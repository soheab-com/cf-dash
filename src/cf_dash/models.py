from __future__ import annotations

from datetime import datetime
from typing import Literal

from advanced_alchemy.base import BigIntAuditBase
from advanced_alchemy.repository import SQLAlchemyAsyncRepository
from advanced_alchemy.service import SQLAlchemyAsyncRepositoryService
from advanced_alchemy.types import DateTimeUTC, EncryptedString
from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from .config import get_settings


def _key() -> str:
    return get_settings().secret_key


class Connection(BigIntAuditBase):
    """The Cloudflare credentials in use. There is at most one row."""

    __tablename__ = "connection"

    kind: Mapped[Literal["token", "oauth"]] = mapped_column(String(10))
    label: Mapped[str] = mapped_column(String(200), default="")
    access_token: Mapped[str] = mapped_column(EncryptedString(key=_key))
    refresh_token: Mapped[str | None] = mapped_column(EncryptedString(key=_key), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTimeUTC(timezone=True), nullable=True)


class Change(BigIntAuditBase):
    """One change made through this app, for the activity list."""

    __tablename__ = "change"

    zone: Mapped[str] = mapped_column(String(255), index=True)
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[str] = mapped_column(String(2000))


class ConnectionRepository(SQLAlchemyAsyncRepository[Connection]):
    model_type = Connection


class ChangeRepository(SQLAlchemyAsyncRepository[Change]):
    model_type = Change


class ConnectionService(SQLAlchemyAsyncRepositoryService[Connection, ConnectionRepository]):
    repository_type = ConnectionRepository


class ChangeService(SQLAlchemyAsyncRepositoryService[Change, ChangeRepository]):
    repository_type = ChangeRepository
