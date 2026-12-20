"""Read-only Cloudflare Tunnels."""

from .conftest import TOKEN2, TUNNEL, ZONE, connect


async def test_tunnels_with_hostnames_linked_to_dns(client):
    await connect(client, label="Personal")
    client.fake.records[ZONE].append(
        {"id": "6" * 32, "type": "CNAME", "name": "app.example.com", "content": f"{TUNNEL}.cfargotunnel.com", "ttl": 1}
    )
    client.fake.records[ZONE].append(
        {"id": "5" * 32, "type": "CNAME", "name": "ssh.example.com", "content": f"{TUNNEL}.cfargotunnel.com", "ttl": 1}
    )
    body = (await client.get("/api/tunnels")).json()
    (account,) = body["accounts"]
    (tunnel,) = account["tunnels"]
    assert tunnel["status"] == "degraded" and tunnel["name"] == "home-lab"
    assert len(tunnel["connectors"]) == 1 and tunnel["connectors"][0]["colos"] == ["ams01", "fra02"]
    hosts = {h["hostname"]: h for h in tunnel["hostnames"]}
    assert hosts["app.example.com"]["service"] == "http://localhost:8080"
    assert hosts["app.example.com"]["record_id"] == "6" * 32 and hosts["app.example.com"]["routed"]
    assert hosts["ssh.example.com"]["zone_id"] == ZONE, "hostnames found only through DNS are listed too"


async def test_missing_permission_is_reported_per_account(client):
    await connect(client, label="Personal")
    await connect(client, TOKEN2, label="Work")
    client.fake.deny[TOKEN2] = {"tunnel"}
    body = (await client.get("/api/tunnels")).json()
    by_label = {a["connection_label"]: a for a in body["accounts"]}
    assert by_label["Work"]["missing_permission"] == "Account → Cloudflare Tunnel → Read"
    assert by_label["Personal"]["missing_permission"] is None
    assert len(by_label["Personal"]["tunnels"]) == 1
