"""Cloudflare Tunnels, read-only: status, connectors and public hostnames, linked to DNS records."""

from __future__ import annotations

import httpx
import msgspec
from litestar import Controller, get
from litestar.di import NamedDependency
from litestar.params import FromQuery

from ..cloudflare import Cloudflare, CloudflareError, DnsRecord, Tunnel
from ..core import Workspace, ZoneEntry, gather_limited

PERMISSION = "Account → Cloudflare Tunnel → Read"


class Connector(msgspec.Struct):
    client_id: str
    version: str
    colos: list[str]
    opened_at: str | None
    origin_ip: str


class PublicHostname(msgspec.Struct):
    hostname: str
    service: str
    path: str | None
    zone_id: str | None
    zone_name: str | None
    record_id: str | None
    # True when the DNS record is a CNAME to this tunnel.
    routed: bool


class TunnelOut(msgspec.Struct):
    id: str
    name: str
    status: str
    created_at: str | None
    remotely_managed: bool
    connectors: list[Connector]
    hostnames: list[PublicHostname]


class AccountTunnels(msgspec.Struct):
    account_id: str
    account_name: str
    connection_label: str
    tunnels: list[TunnelOut]
    missing_permission: str | None = None
    error: str | None = None


class TunnelsOut(msgspec.Struct):
    accounts: list[AccountTunnels]


def connectors(t: Tunnel) -> list[Connector]:
    by_client: dict[str, Connector] = {}
    for c in t.connections:
        key = c.client_id or c.origin_ip
        found = by_client.get(key)
        if found is None:
            by_client[key] = Connector(key, c.client_version, [c.colo_name], c.opened_at, c.origin_ip)
        elif c.colo_name not in found.colos:
            found.colos.append(c.colo_name)
    return list(by_client.values())


def zone_for(hostname: str, zones: list[ZoneEntry]) -> ZoneEntry | None:
    """The most specific zone that contains this hostname."""
    best: ZoneEntry | None = None
    for z in zones:
        if (hostname == z.name or hostname.endswith("." + z.name)) and (best is None or len(z.name) > len(best.name)):
            best = z
    return best


async def load_account(
    cf: Cloudflare, account: tuple[str, str, str], zones: list[ZoneEntry], records: dict[str, list[DnsRecord] | None]
) -> AccountTunnels:
    account_id, account_name, label = account
    try:
        tunnels = await cf.tunnels(account_id)
    except CloudflareError as exc:
        if exc.status in (401, 403):
            return AccountTunnels(account_id, account_name, label, [], missing_permission=PERMISSION)
        return AccountTunnels(account_id, account_name, label, [], error=exc.message)
    except httpx.HTTPError as exc:
        return AccountTunnels(account_id, account_name, label, [], error=str(exc) or "Network error")

    async def describe(t: Tunnel) -> TunnelOut:
        rules: list[tuple[str, str, str | None]] = []
        if t.remote_config:
            try:
                config = await cf.tunnel_config(account_id, t.id)
                if config.config:
                    rules = [(r.hostname, r.service, r.path) for r in config.config.ingress if r.hostname]
            except (CloudflareError, httpx.HTTPError):
                pass
        target = f"{t.id}.cfargotunnel.com"
        # Locally managed tunnels keep their ingress on the server; DNS still shows the routes.
        routed: dict[str, DnsRecord] = {}
        for z in zones:
            for rec in records.get(z.id) or []:
                if rec.type == "CNAME" and rec.content.rstrip(".").lower() == target:
                    routed[rec.name.lower()] = rec
        names = list(dict.fromkeys([h for h, _, _ in rules] + list(routed)))
        hostnames: list[PublicHostname] = []
        for name in names:
            service, path = next(((s, p) for h, s, p in rules if h == name), ("", None))
            z = zone_for(name.lower(), zones)
            rec = routed.get(name.lower())
            if rec is None and z is not None:
                rec = next((r for r in records.get(z.id) or [] if r.name.lower() == name.lower()), None)
            hostnames.append(
                PublicHostname(
                    hostname=name,
                    service=service,
                    path=path,
                    zone_id=z.id if z else None,
                    zone_name=z.name if z else None,
                    record_id=rec.id if rec else None,
                    routed=name.lower() in routed,
                )
            )
        return TunnelOut(t.id, t.name, t.status, t.created_at, t.remote_config, connectors(t), hostnames)

    described = await gather_limited([(lambda t=t: describe(t)) for t in tunnels], limit=4)
    return AccountTunnels(account_id, account_name, label, described)


class TunnelController(Controller):
    path = "/api/tunnels"
    tags = ["tunnels"]

    @get()
    async def list_tunnels(self, workspace: NamedDependency[Workspace], refresh: FromQuery[bool] = False) -> TunnelsOut:
        """Tunnels in every account the connections can see. Needs Account → Cloudflare Tunnel → Read."""
        listing = await workspace.zone_list(refresh)
        zones = listing.zones
        clients = await workspace.clients_for(z.id for z in zones)
        records = await workspace.records_many(clients, fresh=refresh)
        # One client per account: the connection that owns the account's first zone.
        accounts: dict[str, tuple[Cloudflare, tuple[str, str, str]]] = {}
        for z in zones:
            if z.account.id not in accounts:
                accounts[z.account.id] = (clients[z.id], (z.account.id, z.account.name, z.connection_label))
        results = await gather_limited(
            [(lambda cf=cf, acct=acct: load_account(cf, acct, zones, records)) for cf, acct in accounts.values()],
            limit=3,
        )
        return TunnelsOut(sorted(results, key=lambda a: (a.connection_label, a.account_name)))
