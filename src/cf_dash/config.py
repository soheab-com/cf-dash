from __future__ import annotations

import os
from functools import cache
from pathlib import Path

import msgspec

CONFIG_PATH = Path(os.environ.get("CF_DASH_CONFIG", Path.home() / ".config/cf-dash/config.toml"))


class OAuthSettings(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    client_id: str = ""
    client_secret: str = ""
    scopes: list[str] = []

    @property
    def enabled(self) -> bool:
        return bool(self.client_id and self.scopes)


class McpSettings(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    # Deleting records and purging a whole zone's cache stay off until this is true.
    allow_destructive: bool = False


class Settings(msgspec.Struct, frozen=True, forbid_unknown_fields=True):
    dsn: str
    secret_key: str
    origin: str = "https://soheab.com/private/cf"
    host: str = "127.0.0.1"
    port: int = 8806
    oauth: OAuthSettings = OAuthSettings()
    mcp: McpSettings = McpSettings()


@cache
def get_settings() -> Settings:
    return msgspec.toml.decode(CONFIG_PATH.read_bytes(), type=Settings)
