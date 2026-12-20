"""The cf-dash-mcp server, driven through an in-process MCP client."""

import json

import httpx
import msgspec
from mcp import Client

from cf_dash.config import McpSettings, get_settings
from cf_dash.mcp_server import create

from .conftest import TOKEN2, ZONE, ZONE2, connect


def server(fake, destructive=False):
    settings = msgspec.structs.replace(get_settings(), mcp=McpSettings(allow_destructive=destructive))
    return create(settings, httpx.MockTransport(fake))


def text(result):
    assert not result.is_error, result.content[0].text
    return result.content[0].text


async def tool_names(mcp):
    return {t.name for t in (await mcp.list_tools()).tools}


async def test_destructive_tools_are_off_by_default(client):
    await connect(client)
    async with Client(server(client.fake)) as mcp:
        assert await tool_names(mcp) == {
            "list_zones",
            "list_records",
            "add_record",
            "edit_record",
            "set_proxy",
            "purge_cache",
        }
        r = await mcp.call_tool("purge_cache", {"zone": "example.com", "everything": True})
        assert r.is_error
        assert "allow_destructive" in r.content[0].text
    assert not [c for c in client.fake.calls if c[1].endswith("/purge_cache")]


async def test_destructive_tools_when_allowed(client):
    await connect(client)
    async with Client(server(client.fake, destructive=True)) as mcp:
        assert "delete_record" in await tool_names(mcp)
        tools = {t.name: t for t in (await mcp.list_tools()).tools}
        assert tools["delete_record"].annotations.destructive_hint is True
        assert tools["list_zones"].annotations.read_only_hint is True
        records = json.loads(text(await mcp.call_tool("list_records", {"zone": "example.com"})))
        target = records[0]
        out = text(await mcp.call_tool("delete_record", {"zone": "example.com", "record_id": target["id"]}))
        assert out.startswith("Deleted")
        text(await mcp.call_tool("purge_cache", {"zone": ZONE, "everything": True}))
    log = (await client.get("/api/activity?zone=example.com")).json()
    assert [(e["action"], e["source"]) for e in log[:2]] == [("purge", "mcp"), ("dns.delete", "mcp")]


async def test_list_zones_across_connections(client):
    await connect(client, label="Personal")
    await connect(client, token=TOKEN2, label="Work")
    async with Client(server(client.fake)) as mcp:
        zones = json.loads(text(await mcp.call_tool("list_zones", {})))
    assert {(z["name"], z["connection"]) for z in zones} == {("example.com", "Personal"), ("other.org", "Work")}


async def test_add_edit_proxy_and_filter_records(client):
    await connect(client)
    async with Client(server(client.fake)) as mcp:
        rec = json.loads(
            text(
                await mcp.call_tool(
                    "add_record",
                    {"zone": "example.com", "type": "A", "name": "api", "content": "192.0.2.10", "proxied": False},
                )
            )
        )
        assert rec["name"] == "api.example.com"
        rec = json.loads(
            text(
                await mcp.call_tool(
                    "edit_record", {"zone": "example.com", "record_id": rec["id"], "content": "192.0.2.11", "ttl": 300}
                )
            )
        )
        assert (rec["content"], rec["ttl"]) == ("192.0.2.11", 300)
        rec = json.loads(
            text(await mcp.call_tool("set_proxy", {"zone": "example.com", "record_id": rec["id"], "proxied": True}))
        )
        assert rec["proxied"] is True
        found = json.loads(
            text(await mcp.call_tool("list_records", {"zone": "example.com", "name": "api", "type": "a"}))
        )
        assert [r["id"] for r in found] == [rec["id"]]
    log = (await client.get("/api/activity?zone=example.com")).json()
    assert [(e["action"], e["source"]) for e in log[:3]] == [
        ("dns.update", "mcp"),
        ("dns.update", "mcp"),
        ("dns.create", "mcp"),
    ]
    assert log[2]["detail"] == "A api.example.com → 192.0.2.10"


async def test_purge_specific_values(client):
    await connect(client)
    async with Client(server(client.fake)) as mcp:
        out = text(await mcp.call_tool("purge_cache", {"zone": "example.com", "files": ["https://example.com/a.css"]}))
        assert "1" in out
        bad = await mcp.call_tool("purge_cache", {"zone": "example.com", "files": ["not a url"]})
        assert bad.is_error
        both = await mcp.call_tool(
            "purge_cache", {"zone": "example.com", "files": ["https://example.com/"], "tags": ["x"]}
        )
        assert both.is_error
    purges = [c for c in client.fake.calls if c[:2] == ("POST", f"/zones/{ZONE}/purge_cache")]
    assert [c[2] for c in purges] == [{"files": ["https://example.com/a.css"]}]
    log = (await client.get("/api/activity?zone=example.com")).json()
    assert (log[0]["action"], log[0]["source"]) == ("purge", "mcp")


async def test_helpful_errors(client):
    await connect(client)
    async with Client(server(client.fake)) as mcp:
        r = await mcp.call_tool("list_records", {"zone": "nope.example"})
        assert r.is_error and "list_zones" in r.content[0].text
        r = await mcp.call_tool("edit_record", {"zone": "example.com", "record_id": "x"})
        assert r.is_error
        r = await mcp.call_tool("add_record", {"zone": "example.com", "type": "A", "name": "x", "content": ""})
        assert r.is_error
        r = await mcp.call_tool("list_records", {"zone": ZONE2})
        assert r.is_error  # TOKEN2 isn't connected


async def test_not_connected(client):
    async with Client(server(client.fake)) as mcp:
        r = await mcp.call_tool("list_zones", {})
    assert r.is_error
    assert "web app" in r.content[0].text
