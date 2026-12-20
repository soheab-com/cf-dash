from __future__ import annotations

import os
from collections.abc import Mapping
from functools import cache
from pathlib import Path
from typing import Any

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
    # Public URL the app is served at, without a trailing slash. Used for the OAuth redirect.
    origin: str = "http://localhost:8806"
    host: str = "127.0.0.1"
    port: int = 8806
    oauth: OAuthSettings = OAuthSettings()
    mcp: McpSettings = McpSettings()


# Environment variables that override the config file, as (variable, section, key).
# Handy for Docker, where a config file is one more thing to mount.
ENV_KEYS: list[tuple[str, str | None, str]] = [
    ("CF_DASH_DSN", None, "dsn"),
    ("CF_DASH_SECRET_KEY", None, "secret_key"),
    ("CF_DASH_ORIGIN", None, "origin"),
    ("CF_DASH_HOST", None, "host"),
    ("CF_DASH_PORT", None, "port"),
    ("CF_DASH_OAUTH_CLIENT_ID", "oauth", "client_id"),
    ("CF_DASH_OAUTH_CLIENT_SECRET", "oauth", "client_secret"),
    ("CF_DASH_OAUTH_SCOPES", "oauth", "scopes"),  # space or comma separated
    ("CF_DASH_MCP_ALLOW_DESTRUCTIVE", "mcp", "allow_destructive"),
]


def load_settings(path: Path, env: Mapping[str, str]) -> Settings:
    """Settings from the TOML file (if there is one), then environment variables on top."""
    data: dict[str, Any] = msgspec.toml.decode(path.read_bytes(), type=dict[str, Any]) if path.is_file() else {}
    for var, section, key in ENV_KEYS:
        value = env.get(var)
        if value is None or value == "":
            continue
        parsed: str | list[str] = value.replace(",", " ").split() if key == "scopes" else value
        target: dict[str, Any] = data.setdefault(section, {}) if section else data
        target[key] = parsed
    if "dsn" not in data or "secret_key" not in data:
        raise SystemExit(
            f"cf-dash needs a database DSN and a secret key. Set dsn and secret_key in {path}, "
            "or the CF_DASH_DSN and CF_DASH_SECRET_KEY environment variables."
        )
    return msgspec.convert(data, Settings, strict=False)


@cache
def get_settings() -> Settings:
    return load_settings(CONFIG_PATH, os.environ)
