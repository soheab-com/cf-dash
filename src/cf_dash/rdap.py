"""Public registration facts for a domain from RDAP, the JSON successor to WHOIS.

rdap.org redirects each name to its registry's RDAP server, so no bootstrap file is needed.
Nothing here needs a Cloudflare token.
"""

from __future__ import annotations

import httpx
import msgspec

RDAP_URL = "https://rdap.org/domain/{name}"


class RdapEvent(msgspec.Struct, rename="camel"):
    event_action: str
    event_date: str | None = None


class RdapLink(msgspec.Struct):
    href: str = ""
    rel: str = ""


class RdapEntity(msgspec.Struct, rename="camel"):
    roles: list[str] = []
    vcard_array: list[object] | None = None
    entities: list[RdapEntity] = []
    links: list[RdapLink] = []


class RdapNameserver(msgspec.Struct, rename="camel"):
    ldh_name: str = ""


class RdapSecureDns(msgspec.Struct, rename="camel"):
    delegation_signed: bool | None = None


class RdapDomain(msgspec.Struct, rename="camel"):
    status: list[str] = []
    events: list[RdapEvent] = []
    entities: list[RdapEntity] = []
    nameservers: list[RdapNameserver] = []
    secure_dns: RdapSecureDns | None = msgspec.field(default=None, name="secureDNS")


class Registration(msgspec.Struct, kw_only=True):
    """What the registry says. `found` is False when the TLD has no RDAP server or the lookup failed."""

    found: bool
    registrar: str | None = None
    registrar_url: str | None = None
    created: str | None = None
    expires: str | None = None
    updated: str | None = None
    statuses: list[str] = []
    name_servers: list[str] = []
    dnssec_signed: bool | None = None


def _full_name(entity: RdapEntity) -> str | None:
    """The vCard "fn" of an entity: ["vcard", [["fn", {}, "text", "Name"], ...]]."""
    if not entity.vcard_array or len(entity.vcard_array) < 2 or not isinstance(entity.vcard_array[1], list):
        return None
    rows: list[object] = entity.vcard_array[1]  # pyright: ignore[reportUnknownVariableType]
    for row in rows:
        if isinstance(row, list) and len(row) >= 4 and row[0] == "fn" and isinstance(row[3], str):  # pyright: ignore[reportUnknownArgumentType]
            return row[3] or None
    return None


def _registrar(entities: list[RdapEntity]) -> RdapEntity | None:
    for entity in entities:
        if "registrar" in entity.roles:
            return entity
        if found := _registrar(entity.entities):
            return found
    return None


def summarize(domain: RdapDomain) -> Registration:
    dates = {e.event_action: e.event_date for e in domain.events}
    registrar = _registrar(domain.entities)
    url = None
    if registrar:
        url = next(
            (link.href for link in registrar.links if link.rel == "about" and link.href.startswith("https://")), None
        )
    return Registration(
        found=True,
        registrar=_full_name(registrar) if registrar else None,
        registrar_url=url,
        created=dates.get("registration"),
        expires=dates.get("expiration"),
        updated=dates.get("last changed"),
        statuses=domain.status,
        name_servers=sorted(ns.ldh_name.lower().rstrip(".") for ns in domain.nameservers if ns.ldh_name),
        dnssec_signed=domain.secure_dns.delegation_signed if domain.secure_dns else None,
    )


async def lookup(http: httpx.AsyncClient, name: str) -> Registration:
    """Ask the registry about `name`. Any failure becomes `found=False`."""
    try:
        resp = await http.get(
            RDAP_URL.format(name=name),
            headers={"Accept": "application/rdap+json, application/json"},
            follow_redirects=True,
            timeout=10,
        )
        if resp.is_error:
            return Registration(found=False)
        return summarize(msgspec.json.decode(resp.content, type=RdapDomain))
    except (httpx.HTTPError, msgspec.DecodeError):
        return Registration(found=False)
