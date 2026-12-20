"""Settings from config.toml and environment variables."""

import pytest

from cf_dash.config import load_settings


def test_file_only(tmp_path):
    path = tmp_path / "config.toml"
    path.write_text('dsn = "postgresql+asyncpg:///x"\nsecret_key = "k"\n[mcp]\nallow_destructive = true\n')
    s = load_settings(path, {})
    assert (s.dsn, s.port, s.origin, s.mcp.allow_destructive) == (
        "postgresql+asyncpg:///x",
        8806,
        "http://localhost:8806",
        True,
    )


def test_env_only_and_types():
    env = {
        "CF_DASH_DSN": "postgresql+asyncpg://u:p@db/cf",
        "CF_DASH_SECRET_KEY": "k",
        "CF_DASH_PORT": "9000",
        "CF_DASH_HOST": "0.0.0.0",
        "CF_DASH_OAUTH_CLIENT_ID": "id",
        "CF_DASH_OAUTH_SCOPES": "zone:read, dns:edit",
        "CF_DASH_MCP_ALLOW_DESTRUCTIVE": "true",
    }
    s = load_settings(__import__("pathlib").Path("/nonexistent/config.toml"), env)
    assert (s.port, s.host, s.oauth.client_id, s.oauth.scopes) == (9000, "0.0.0.0", "id", ["zone:read", "dns:edit"])
    assert s.mcp.allow_destructive is True


def test_env_overrides_file(tmp_path):
    path = tmp_path / "config.toml"
    path.write_text('dsn = "a"\nsecret_key = "k"\nport = 1\n[oauth]\nclient_id = "file"\n')
    s = load_settings(path, {"CF_DASH_PORT": "2", "CF_DASH_OAUTH_CLIENT_SECRET": "s", "CF_DASH_ORIGIN": ""})
    assert (s.port, s.oauth.client_id, s.oauth.client_secret) == (2, "file", "s")


def test_missing_required(tmp_path):
    with pytest.raises(SystemExit, match="CF_DASH_SECRET_KEY"):
        load_settings(tmp_path / "none.toml", {"CF_DASH_DSN": "x"})
