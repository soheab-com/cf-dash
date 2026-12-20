from cf_dash.rdap import RdapDomain, RdapEntity, summarize

from .conftest import ZONE, connect


async def test_registration_follows_the_registry_and_is_cached(client):
    await connect(client)
    r = await client.get(f"/api/zones/{ZONE}/registration")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["found"] is True
    assert body["registrar"] == "Example Registrar, Inc."
    assert body["registrar_url"] == "https://registrar.test"
    assert body["created"] == "1995-08-14T04:00:00Z"
    assert body["expires"] == "2027-08-13T04:00:00Z"
    assert body["statuses"] == ["client transfer prohibited", "server delete prohibited"]
    assert body["name_servers"] == ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"]
    assert body["dnssec_signed"] is False
    await client.get(f"/api/zones/{ZONE}/registration")
    assert client.fake.rdap_calls == 1


async def test_registration_unknown_tld_is_not_cached(client):
    await connect(client)
    client.fake.rdap.clear()
    for _ in range(2):
        body = (await client.get(f"/api/zones/{ZONE}/registration")).json()
        assert body == {
            "found": False,
            "registrar": None,
            "registrar_url": None,
            "created": None,
            "expires": None,
            "updated": None,
            "statuses": [],
            "name_servers": [],
            "dnssec_signed": None,
        }
    assert client.fake.rdap_calls == 2


def test_registrar_found_in_nested_entities_and_odd_vcards():
    reseller = RdapEntity(roles=["registrar"], vcard_array=["vcard", [["fn", {}, "text", "Nested"]]])
    domain = RdapDomain(entities=[RdapEntity(roles=["registrant"], vcard_array=["vcard"], entities=[reseller])])
    assert summarize(domain).registrar == "Nested"
    assert summarize(RdapDomain(entities=[RdapEntity(roles=["registrar"], vcard_array=["x", "y"])])).registrar is None
