"""Search across every zone and connection."""

from .conftest import TOKEN2, ZONE, ZONE2, H, connect


async def seed(client):
    await connect(client, label="Personal")
    await connect(client, TOKEN2, label="Work")
    client.fake.records[ZONE2].append(
        {"id": "9" * 32, "type": "TXT", "name": "other.org", "content": "v=spf1 -all", "ttl": 1, "comment": "mail"}
    )


async def test_finds_zones_and_records_everywhere(client):
    await seed(client)
    r = await client.get("/api/search", params={"q": "192.0.2"})
    body = r.json()
    assert [h["zone_id"] for h in body["records"]] == [ZONE]
    assert body["records"][0]["connection_label"] == "Personal"

    body = (await client.get("/api/search", params={"q": "other"})).json()
    assert [z["id"] for z in body["zones"]] == [ZONE2]
    assert body["records"][0]["record"]["type"] == "TXT"

    body = (await client.get("/api/search", params={"q": "MAIL"})).json()
    assert body["total_records"] == 1, "comments are searched, case-insensitively"


async def test_results_are_cached_but_writes_show_up(client):
    await seed(client)
    await client.get("/api/search", params={"q": "192.0"})
    calls = len(client.fake.calls)
    await client.get("/api/search", params={"q": "192.0"})
    await client.get("/api/search", params={"q": "192.0."})
    assert len(client.fake.calls) == calls, "typing more reuses cached record lists"

    r = await client.post(
        f"/api/zones/{ZONE}/dns", json={"type": "A", "name": "new.example.com", "content": "192.0.2.50"}, headers=H
    )
    assert r.status_code == 201
    body = (await client.get("/api/search", params={"q": "192.0"})).json()
    assert body["total_records"] == 2


async def test_unreadable_zone_is_reported(client):
    await seed(client)
    client.fake.broken.add(("GET", f"/zones/{ZONE2}/dns_records"))
    body = (await client.get("/api/search", params={"q": "zz"})).json()
    assert body["unavailable"] == ["other.org"]


async def test_query_must_be_two_characters(client):
    await seed(client)
    assert (await client.get("/api/search", params={"q": "a"})).status_code == 400
