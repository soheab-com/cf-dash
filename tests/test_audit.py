"""The audit log: filters, paging, facets, export, and what gets logged."""

import csv
import io
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from cf_dash.config import get_settings

from .conftest import TOKEN2, ZONE, ZONE2, H, connect


@pytest.fixture
async def audit(client):
    engine = create_async_engine(get_settings().dsn)
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM change"))
    await engine.dispose()
    return client


async def page(c, **params):
    r = await c.get("/api/audit", params=params)
    assert r.status_code == 200, r.text
    return r.json()


async def test_entries_know_zone_id_and_connection(audit):
    c = audit
    await connect(c, label="Personal")
    await connect(c, token=TOKEN2, label="Work")
    await c.post(
        f"/api/zones/{ZONE}/dns", json={"type": "A", "name": "a.example.com", "content": "192.0.2.1"}, headers=H
    )
    await c.post(f"/api/zones/{ZONE2}/purge", json={"everything": True}, headers=H)
    items = (await page(c))["items"]
    purge, dns = items[0], items[1]
    assert (purge["zone"], purge["zone_id"], purge["connection"], purge["category"]) == (
        "other.org",
        ZONE2,
        "Work",
        "cache",
    )
    assert (dns["zone_id"], dns["connection"], dns["category"], dns["source"]) == (ZONE, "Personal", "dns", "web")
    added = [e for e in items if e["action"] == "connection.add"]
    assert [(e["zone"], e["connection"], e["category"]) for e in added] == [
        ("", "Work", "connections"),
        ("", "Personal", "connections"),
    ]


async def test_connection_and_template_changes_are_logged(audit):
    c = audit
    conn = await connect(c, label="Personal")
    await c.patch(f"/api/connections/{conn['id']}", json={"label": "Home"}, headers=H)
    r = await c.post(
        "/api/templates",
        json={"name": "Mail", "records": [{"type": "MX", "name": "@", "content": "mx.example.net", "priority": 10}]},
        headers=H,
    )
    await c.delete(f"/api/templates/{r.json()['id']}", headers=H)
    await c.delete(f"/api/connections/{conn['id']}", headers=H)
    log = (await page(c, zone="-"))["items"]
    assert [(e["action"], e["detail"]) for e in log] == [
        ("connection.remove", "Removed Home"),
        ("template.delete", "Deleted template Mail"),
        ("template.save", "Created template Mail (1 record)"),
        ("connection.rename", "Personal → Home"),
        ("connection.add", "Added Personal (API token, 1 domain)"),
    ]


async def test_filters_and_paging(audit):
    c = audit
    await connect(c, label="Personal")
    await connect(c, token=TOKEN2, label="Work")
    for i in range(5):
        await c.patch(
            f"/api/zones/{ZONE}/settings/development_mode", json={"value": "on" if i % 2 else "off"}, headers=H
        )
    await c.post(f"/api/zones/{ZONE}/purge", json={"files": ["https://example.com/100%_done.css"]}, headers=H)
    await c.post(f"/api/zones/{ZONE2}/dns", json={"type": "TXT", "name": "t.other.org", "content": "hello"}, headers=H)

    assert len((await page(c, category="settings"))["items"]) == 5
    assert [e["zone"] for e in (await page(c, zone="other.org"))["items"]] == ["other.org"]
    assert len((await page(c, connection="Work"))["items"]) == 2  # connection.add + dns.create
    assert (await page(c, source="mcp"))["items"] == []
    hits = (await page(c, q="100%"))["items"]
    assert [e["action"] for e in hits] == ["purge"]
    # % and _ are matched literally, not as LIKE wildcards.
    assert [e["action"] for e in (await page(c, q="%"))["items"]] == ["purge"]
    assert [e["action"] for e in (await page(c, q="0%_d"))["items"]] == ["purge"]

    first = await page(c, category="settings", limit=2)
    assert len(first["items"]) == 2 and first["next_before"] == first["items"][-1]["id"]
    second = await page(c, category="settings", limit=2, before=first["next_before"])
    third = await page(c, category="settings", limit=2, before=second["next_before"])
    ids = [e["id"] for e in first["items"] + second["items"] + third["items"]]
    assert len(set(ids)) == 5 and ids == sorted(ids, reverse=True)
    assert third["next_before"] is None

    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    assert (await page(c, since=future))["items"] == []
    assert len((await page(c, until=future, category="settings"))["items"]) == 5


async def test_bad_filters_are_rejected(audit):
    assert (await audit.get("/api/audit", params={"category": "nope"})).status_code == 400
    assert (await audit.get("/api/audit", params={"limit": 0})).status_code == 400


async def test_facets(audit):
    c = audit
    await connect(c, label="Personal")
    await c.post(f"/api/zones/{ZONE}/purge", json={"everything": True}, headers=H)
    await c.post(f"/api/zones/{ZONE}/purge", json={"everything": True}, headers=H)
    f = (await c.get("/api/audit/facets")).json()
    assert f["total"] == 3
    assert {z["key"]: z["count"] for z in f["zones"]} == {"example.com": 2, "-": 1}
    assert {x["key"]: x["count"] for x in f["categories"]} == {"cache": 2, "connections": 1}
    assert f["sources"] == [{"key": "web", "label": "Web", "count": 3}]
    assert f["connections"] == [{"key": "Personal", "label": "Personal", "count": 3}]


async def test_export_csv(audit):
    c = audit
    await connect(c, label="=cmd")
    await c.post(f"/api/zones/{ZONE}/purge", json={"everything": True}, headers=H)
    r = await c.get("/api/audit/export", params={"category": "cache"})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[0] == ["time (UTC)", "zone", "action", "detail", "source", "connection"]
    assert rows[1][1:] == ["example.com", "purge", "everything", "web", "'=cmd"]
    assert len(rows) == 2
