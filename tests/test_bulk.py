"""Bulk DNS: one zone, several zones, and find-and-replace with a preview."""

import pytest

from .conftest import REC, TOKEN2, ZONE, ZONE2, H, connect


def rec(rid, name, content, rtype="A", proxied=False):
    return {"id": rid, "type": rtype, "name": name, "content": content, "ttl": 1, "proxied": proxied, "proxiable": True}


@pytest.fixture
async def two(client):
    await connect(client, label="Personal")
    await connect(client, TOKEN2, label="Work")
    client.fake.records[ZONE] += [
        rec("2" * 32, "www.example.com", "192.0.2.1"),
        rec("3" * 32, "mx.example.com", "192.0.2.9"),
    ]
    client.fake.records[ZONE2] += [
        rec("4" * 32, "other.org", "192.0.2.1"),
        rec("5" * 32, "txt.other.org", "v=spf1 ip4:192.0.2.1 -all", "TXT"),
    ]
    return client


async def activity(client, zone):
    return (await client.get("/api/activity", params={"zone": zone})).json()


async def test_bulk_proxy_reports_each_record(two):
    two.fake.broken.add(("PATCH", f"/zones/{ZONE}/dns_records/{'3' * 32}"))
    r = await two.post(
        f"/api/zones/{ZONE}/dns/bulk",
        json={"ids": [REC, "2" * 32, "3" * 32], "action": "proxy", "proxied": True},
        headers=H,
    )
    body = r.json()
    assert r.status_code == 200 and body["succeeded"] == 2 and body["failed"] == 1
    failed = [x for x in body["results"] if not x["ok"]]
    assert failed[0]["record_id"] == "3" * 32 and failed[0]["error"] == "Simulated failure"
    log = await activity(two, "example.com")
    assert [e["action"] for e in log[:2]] == ["dns.update", "dns.update"], "each success is its own change"


async def test_bulk_delete_and_ttl(two):
    r = await two.post(f"/api/zones/{ZONE}/dns/bulk", json={"ids": ["2" * 32], "action": "ttl", "ttl": 300}, headers=H)
    assert r.json()["results"][0]["record"]["ttl"] == 300
    r = await two.post(f"/api/zones/{ZONE}/dns/bulk", json={"ids": ["2" * 32, "9" * 32], "action": "delete"}, headers=H)
    body = r.json()
    assert body["succeeded"] == 1 and body["failed"] == 1
    assert all(x["id"] != "2" * 32 for x in two.fake.records[ZONE])
    assert (await activity(two, "example.com"))[0]["detail"].startswith("Bulk: A www.example.com")
    bad = await two.post(f"/api/zones/{ZONE}/dns/bulk", json={"ids": [REC], "action": "ttl"}, headers=H)
    assert bad.status_code == 400


async def test_cross_zone_add(two):
    r = await two.post(
        "/api/dns/bulk-add",
        json={
            "zone_ids": [ZONE, ZONE2],
            "records": [
                {"type": "CNAME", "name": "status", "content": "status.{domain}.example.net"},
                {"type": "TXT", "name": "@", "content": "hello"},
            ],
        },
        headers=H,
    )
    body = r.json()
    assert body["succeeded"] == 4, body
    names = sorted(x["record"]["name"] for x in body["results"])
    assert names == ["example.com", "other.org", "status.example.com", "status.other.org"]
    contents = {x["record"]["content"] for x in body["results"]}
    assert "status.other.org.example.net" in contents
    assert (await activity(two, "other.org"))[0]["action"] == "dns.create"


async def test_find_replace_preview_then_apply(two):
    r = await two.post("/api/dns/find", json={"find": "192.0.2.1", "replace": "198.51.100.1"}, headers=H)
    found = r.json()["matches"]
    assert {(m["zone_name"], m["record"]["name"]) for m in found} == {
        ("example.com", "example.com"),
        ("example.com", "www.example.com"),
        ("other.org", "other.org"),
    }, "exact mode leaves the TXT record alone"
    assert all(m["new_content"] == "198.51.100.1" for m in found)
    assert not any(c[0] == "PATCH" for c in two.fake.calls), "preview changes nothing"

    # One record changes after the preview; it must be skipped, the rest applied.
    two.fake.records[ZONE2][0]["content"] = "203.0.113.5"
    items = [
        {"zone_id": m["zone_id"], "record_id": m["record"]["id"], "content": m["record"]["content"]} for m in found
    ]
    r = await two.post(
        "/api/dns/apply",
        json={"action": "replace", "find": "192.0.2.1", "replace": "198.51.100.1", "items": items},
        headers=H,
    )
    body = r.json()
    assert body["succeeded"] == 2 and body["failed"] == 1
    assert "Changed since the preview" in next(x for x in body["results"] if not x["ok"])["error"]
    assert two.fake.records[ZONE][0]["content"] == "198.51.100.1"


async def test_contains_mode_and_delete(two):
    r = await two.post(
        "/api/dns/find",
        json={"find": "ip4:192.0.2.1", "mode": "contains", "replace": "ip4:198.51.100.1", "type": "TXT"},
        headers=H,
    )
    (match,) = r.json()["matches"]
    assert match["new_content"] == "v=spf1 ip4:198.51.100.1 -all"
    r = await two.post("/api/dns/find", json={"find": "192.0.2.9", "zone_ids": [ZONE]}, headers=H)
    (match,) = r.json()["matches"]
    item = {"zone_id": ZONE, "record_id": match["record"]["id"], "content": "192.0.2.9"}
    r = await two.post("/api/dns/apply", json={"action": "delete", "find": "192.0.2.9", "items": [item]}, headers=H)
    assert r.json()["succeeded"] == 1
    assert (await activity(two, "example.com"))[0]["detail"].startswith("Find & delete: A mx.example.com")
