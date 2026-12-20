"""Several stored Cloudflare connections at once."""

import asyncpg

from .conftest import REC, TOKEN, TOKEN2, ZONE, ZONE2, H, connect


async def test_two_connections_merge_zones(client):
    first = await connect(client, label="Personal")
    second = await connect(client, TOKEN2, label="Work")
    assert first["id"] != second["id"]
    listing = (await client.get("/api/connection")).json()
    assert [c["label"] for c in listing["connections"]] == ["Personal", "Work"]
    assert listing["connections"][1]["detail"] == "API token, 1 domain"

    zones = (await client.get("/api/zones")).json()
    by_id = {z["id"]: z for z in zones["zones"]}
    assert by_id[ZONE]["connection_label"] == "Personal"
    assert by_id[ZONE2]["connection_label"] == "Work"
    assert zones["errors"] == []


async def test_zone_routes_use_the_owning_connection(client):
    await connect(client, label="Personal")
    await connect(client, TOKEN2, label="Work")
    await client.get("/api/zones")
    r = await client.post(
        f"/api/zones/{ZONE2}/dns", json={"type": "A", "name": "www.other.org", "content": "198.51.100.7"}, headers=H
    )
    assert r.status_code == 201, r.text
    method, path, _ = client.fake.calls[-1]
    assert (method, path) == ("POST", f"/zones/{ZONE2}/dns_records")
    # Zone routes look up the owner even when the zone list wasn't loaded first.
    r = await client.get(f"/api/zones/{ZONE}/dns")
    assert r.json()[0]["id"] == REC


async def test_unknown_zone_is_404(client):
    await connect(client)
    r = await client.get(f"/api/zones/{'e' * 32}/dns")
    assert r.status_code == 404 and r.json()["code"] == "unknown_zone"


async def test_rename_recheck_and_remove(client):
    conn = await connect(client)
    cid = conn["id"]
    r = await client.patch(f"/api/connections/{cid}", json={"label": "Main account"}, headers=H)
    assert r.json()["label"] == "Main account"

    r = await client.post(f"/api/connections/{cid}/check", headers=H)
    assert r.status_code == 200 and r.json()["status"] == "ok" and r.json()["checked_at"]

    # A revoked token shows as an error instead of breaking the list.
    client.fake.tokens.pop(TOKEN)
    r = await client.post(f"/api/connections/{cid}/check", headers=H)
    assert r.json()["status"] == "error" and "Invalid API Token" in r.json()["error"]
    client.fake.tokens[TOKEN] = [ZONE]

    r = await client.delete(f"/api/connections/{cid}", headers=H)
    assert r.status_code == 200
    assert (await client.get("/api/connection")).json()["connected"] is False
    assert (await client.patch(f"/api/connections/{cid}", json={"label": "x"}, headers=H)).status_code == 404


async def test_failing_connection_does_not_hide_others(client):
    await connect(client, label="Personal")
    await connect(client, TOKEN2, label="Work")
    client.fake.tokens.pop(TOKEN2)
    zones = (await client.get("/api/zones?refresh=true")).json()
    assert [z["id"] for z in zones["zones"]] == [ZONE]
    assert zones["errors"][0]["label"] == "Work"


async def test_replace_token(client):
    conn = await connect(client)
    r = await client.put(f"/api/connections/{conn['id']}/token", json={"token": TOKEN2}, headers=H)
    assert r.status_code == 200, r.text
    zones = (await client.get("/api/zones?refresh=true")).json()["zones"]
    assert [z["id"] for z in zones] == [ZONE2]
    bad = await client.put(f"/api/connections/{conn['id']}/token", json={"token": "x" * 24}, headers=H)
    assert bad.status_code == 400


async def test_legacy_single_connection_is_migrated(client):
    """A database from before multiple connections keeps its connection after the new columns arrive."""
    conn = await asyncpg.connect(host="/var/run/postgresql", database="cf_dash_test")
    try:
        await connect(client)
        await conn.execute("ALTER TABLE connection DROP COLUMN detail, DROP COLUMN status")
        await conn.execute("UPDATE connection SET label = 'API token, 1 domain'")
        from sqlalchemy.ext.asyncio import create_async_engine

        from cf_dash.config import get_settings
        from cf_dash.core import prepare_database

        engine = create_async_engine(get_settings().dsn)
        await prepare_database(engine)
        await engine.dispose()
        row = await conn.fetchrow("SELECT label, detail, status FROM connection")
        assert row["detail"] == "API token, 1 domain" and row["status"] == "ok"
    finally:
        await conn.close()
    zones = (await client.get("/api/zones")).json()["zones"]
    assert zones[0]["id"] == ZONE
