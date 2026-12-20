// Sample accounts, domains and everything around them. Every name is made up (.example is reserved).

const ACCOUNT_PERSONAL = "5a3e0c7b9d2f4a61b8e7c05d3f9a2b14";
const ACCOUNT_ACME = "a0c47e1f3b5d49e2a6f8c1d0b7e3f925";

export const ZONES = {
  sam: "3f2a9c41d07e4b8a9e1c6d5b2f0a7e33",
  notes: "8b14e7c2a9f04d3e81c5b6a7d2e0f914",
  photos: "c6e0d2a4b8f14a7c9e3d5b1f0a8c2e47",
  bakery: "1d9f3b5e7a0c42e6b8d4f2a6c0e8b391",
  status: "e7a2c4f6b8d04e1a9c3f5b7d1e0a2c68",
};

const TUNNELS = { home: "4c7e9a1b-3d5f-4e2a-8b6c-0d9f1e3a5b7c", shop: "9e1a3c5b-7d0f-42e4-a6b8-c1d3e5f7a9b0" };

const iso = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
const ago = (now, ms) => iso(now.getTime() - ms);
const ahead = (now, ms) => iso(now.getTime() + ms);
const H = 3600e3, D = 24 * H;

let counter = 0;
const rid = (zone) => (zone.slice(0, 20) + (++counter).toString(16).padStart(12, "0"));

function zone(id, name, account, plan, now, extra = {}) {
  const plans = { free: "Free Website", pro: "Pro Website" };
  return {
    id, name, status: "active", paused: false, type: "full",
    plan: { name: plans[plan], legacy_id: plan },
    account,
    name_servers: ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"],
    original_name_servers: ["ns1.registrar-servers.example", "ns2.registrar-servers.example"],
    modified_on: ago(now, 3 * D),
    activated_on: ago(now, extra.age || 400 * D),
    ...extra.zone,
  };
}

function records(zoneId, name, list, now) {
  return list.map(([type, sub, content, opts = {}], i) => {
    const full = sub === "@" ? name : `${sub}.${name}`;
    const proxiable = ["A", "AAAA", "CNAME"].includes(type);
    return {
      id: rid(zoneId), type, name: full, content,
      ttl: opts.ttl ?? 1,
      proxied: proxiable ? (opts.proxied ?? true) : false,
      proxiable,
      ...(opts.priority != null && { priority: opts.priority }),
      ...(opts.comment && { comment: opts.comment }),
      modified_on: ago(now, (i * 7 + 2) * D),
    };
  });
}

const mail = (name, dkim = true) => [
  ["MX", "@", "route1.mx.mailhost.example", { priority: 10, proxied: false, ttl: 3600 }],
  ["MX", "@", "route2.mx.mailhost.example", { priority: 20, proxied: false, ttl: 3600 }],
  ["TXT", "@", '"v=spf1 include:_spf.mailhost.example ~all"', { ttl: 3600 }],
  ["TXT", "_dmarc", `"v=DMARC1; p=quarantine; rua=mailto:dmarc@${name}"`, { ttl: 3600 }],
  ...(dkim ? [["TXT", "mh1._domainkey", '"v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu3kT9"', { ttl: 3600 }]] : []),
];

function settings(overrides = {}) {
  const base = {
    ssl: "full", always_use_https: "on", min_tls_version: "1.2", automatic_https_rewrites: "on", tls_1_3: "on",
    security_level: "medium", development_mode: "off", cache_level: "aggressive", browser_cache_ttl: 14400,
    ipv6: "on", browser_check: "on", email_obfuscation: "on", hotlink_protection: "off", brotli: "on",
    early_hints: "off", http3: "on", "0rtt": "off", always_online: "off",
  };
  return Object.entries({ ...base, ...overrides }).map(([id, value]) => ({ id, value, editable: true }));
}

function certs(name, now, authority = "lets_encrypt", daysLeft = 61) {
  return [{
    id: "pack" + name.replace(/\W/g, ""), type: "universal", status: "active",
    hosts: [name, `*.${name}`], certificate_authority: authority, validity_days: 90,
    certificates: [
      { id: "c1" + name.length, issuer: authority === "google" ? "Google Trust Services" : "Let's Encrypt", expires_on: ahead(now, daysLeft * D), status: "active" },
      { id: "c2" + name.length, issuer: "Let's Encrypt", expires_on: ahead(now, daysLeft * D), status: "active" },
    ],
  }];
}

function rdap(name, registrar, created, expires, servers, signed = false) {
  return {
    found: true, registrar, registrar_url: `https://${registrar.toLowerCase().replace(/[^a-z]+/g, "-")}.example`,
    created, expires, updated: created.slice(0, 4) === "2019" ? "2026-03-02T10:12:00Z" : "2026-09-18T08:40:11Z",
    statuses: ["client transfer prohibited"], name_servers: servers, dnssec_signed: signed,
  };
}

const redirect = (id, host, path, target, code = 301, enabled = true, description = "") => ({
  id, action: "redirect", enabled,
  expression: path ? `(http.host eq "${host}" and http.request.uri.path eq "${path}")` : `(http.host eq "${host}")`,
  description: description || `${host}${path || ""} → ${target}`,
  action_parameters: { from_value: { target_url: { value: target }, status_code: code, preserve_query_string: true } },
});

// Built fresh on every call, so the open incident is always recent.
export function statusPage(now) {
  const t = (ms) => ago(now, ms);
  const comp = (id, name, s, group_id, position) => ({ id, name, status: s, group_id, position });
  return {
    summary: {
      status: { indicator: "minor", description: "Minor Service Outage" },
      page: { updated_at: t(20 * 60e3) },
      components: [
        { id: "svc-api", name: "Cloudflare API", status: "operational", position: 1, description: "The v4 API and dashboard" },
        { id: "svc-dns", name: "Authoritative DNS", status: "operational", position: 2 },
        { id: "svc-cache", name: "Cache purge", status: "degraded_performance", position: 3, description: "Purging content from the edge" },
        { id: "svc-tunnel", name: "Cloudflare Tunnel", status: "operational", position: 4 },
        { id: "g-eu", name: "Europe", status: "partial_outage", group: true, position: 5 },
        comp("ams", "Amsterdam, Netherlands - (AMS)", "operational", "g-eu", 1),
        comp("fra", "Frankfurt, Germany - (FRA)", "partial_outage", "g-eu", 2),
        comp("lhr", "London, United Kingdom - (LHR)", "under_maintenance", "g-eu", 3),
        comp("cdg", "Paris, France - (CDG)", "operational", "g-eu", 4),
        comp("mad", "Madrid, Spain - (MAD)", "operational", "g-eu", 5),
        { id: "g-na", name: "North America", status: "operational", group: true, position: 6 },
        comp("iad", "Ashburn, VA, United States - (IAD)", "operational", "g-na", 1),
        comp("ord", "Chicago, IL, United States - (ORD)", "operational", "g-na", 2),
        comp("sjc", "San Jose, CA, United States - (SJC)", "operational", "g-na", 3),
        comp("yyz", "Toronto, ON, Canada - (YYZ)", "operational", "g-na", 4),
        { id: "g-ap", name: "Asia Pacific", status: "operational", group: true, position: 7 },
        comp("sin", "Singapore, Singapore - (SIN)", "operational", "g-ap", 1),
        comp("nrt", "Tokyo, Japan - (NRT)", "operational", "g-ap", 2),
        comp("syd", "Sydney, NSW, Australia - (SYD)", "operational", "g-ap", 3),
      ],
      incidents: [{
        id: "inc-fra", name: "Increased errors in Frankfurt", status: "identified", impact: "minor",
        shortlink: "https://www.cloudflarestatus.com/", created_at: t(95 * 60e3), updated_at: t(20 * 60e3),
        incident_updates: [
          { status: "identified", body: "We've found the cause and are rerouting traffic away from part of the Frankfurt data center.", created_at: t(20 * 60e3) },
          { status: "investigating", body: "We're looking into a rise in 5xx errors for some visitors in Frankfurt.", created_at: t(95 * 60e3) },
        ],
        components: [{ name: "Frankfurt, Germany - (FRA)" }, { name: "Cache purge" }],
      }],
      scheduled_maintenances: [{
        id: "mnt-lhr", name: "London (LHR) data center maintenance", status: "in_progress", impact: "maintenance",
        shortlink: "https://www.cloudflarestatus.com/", created_at: t(3 * D), scheduled_for: t(H), scheduled_until: ahead(now, 3 * H),
        incident_updates: [{ status: "in_progress", body: "Scheduled maintenance is under way. Traffic may be served from nearby data centers.", created_at: t(H) }],
        components: [{ name: "London, United Kingdom - (LHR)" }],
      }],
    },
    history: [
      ["Delayed analytics in the dashboard", "minor", 2],
      ["Elevated API latency", "minor", 5],
      ["Workers deployments failing for some users", "major", 9],
      ["DNS resolution issues in Sydney", "minor", 14],
      ["Dashboard login problems", "minor", 21],
    ].map(([name, impact, days], i) => ({
      id: `past-${i}`, name, status: "resolved", impact, shortlink: "https://www.cloudflarestatus.com/",
      created_at: t(days * D + 2 * H), resolved_at: t(days * D),
      incident_updates: [
        { status: "resolved", body: "This incident has been resolved.", created_at: t(days * D) },
        { status: "monitoring", body: "A fix has been rolled out and we're watching the results.", created_at: t(days * D + H) },
        { status: "investigating", body: "We're investigating reports of this issue.", created_at: t(days * D + 2 * H) },
      ],
      components: [],
    })),
  };
}

export function seed(now) {
  counter = 0;
  const personal = { id: ACCOUNT_PERSONAL, name: "Sam's account" };
  const acme = { id: ACCOUNT_ACME, name: "Acme Co" };
  const z = ZONES;
  const zones = {
    [z.sam]: zone(z.sam, "sam-builds.example", personal, "free", now, { age: 900 * D }),
    [z.notes]: zone(z.notes, "pocketnotes.example", personal, "free", now, { age: 320 * D }),
    [z.photos]: zone(z.photos, "lakehouse-photos.example", personal, "free", now, { age: 40 * D }),
    [z.bakery]: zone(z.bakery, "acme-bakery.example", acme, "pro", now, { age: 1500 * D }),
    [z.status]: zone(z.status, "acme-status.example", acme, "free", now, { age: 210 * D }),
  };
  const name = (id) => zones[id].name;
  const dns = {
    [z.sam]: records(z.sam, name(z.sam), [
      ["A", "@", "203.0.113.24"],
      ["AAAA", "@", "2001:db8:24::1"],
      ["CNAME", "www", "sam-builds.example"],
      ["CNAME", "blog", "sam-builds.pages.example", { comment: "Static blog" }],
      ["CNAME", "home", `${TUNNELS.home}.cfargotunnel.com`, { comment: "Home lab via tunnel" }],
      ["CNAME", "media", `${TUNNELS.home}.cfargotunnel.com`],
      ["A", "vpn", "198.51.100.7", { proxied: false, ttl: 300 }],
      ...mail(name(z.sam)),
      ["TXT", "@", '"google-site-verification=Xb4rT0demoDemo2kQ"', { ttl: 3600 }],
      ["CAA", "@", '0 issue "letsencrypt.org"', { ttl: 3600 }],
    ], now),
    [z.notes]: records(z.notes, name(z.notes), [
      ["A", "@", "192.0.2.80"],
      ["A", "@", "192.0.2.81"],
      ["CNAME", "www", "pocketnotes.example"],
      ["CNAME", "app", "pocketnotes-app.hosting.example"],
      ["CNAME", "api", "pocketnotes-api.hosting.example"],
      ["CNAME", "status", "stats.uptime.example", { proxied: false }],
      ["TXT", "@", '"v=spf1 -all"', { ttl: 3600, comment: "No mail from this domain" }],
      ["TXT", "_dmarc", '"v=DMARC1; p=reject"', { ttl: 3600 }],
    ], now),
    [z.photos]: records(z.photos, name(z.photos), [
      ["A", "@", "203.0.113.150"],
      ["CNAME", "www", "lakehouse-photos.example"],
      ["CNAME", "img", "lakehouse.cdn-bucket.example", { comment: "Image storage" }],
      ["A", "old", "198.51.100.44", { proxied: false, ttl: 3600, comment: "Old server, remove after move" }],
    ], now),
    [z.bakery]: records(z.bakery, name(z.bakery), [
      ["A", "@", "198.51.100.10"],
      ["AAAA", "@", "2001:db8:ac::10"],
      ["CNAME", "www", "acme-bakery.example"],
      ["CNAME", "shop", `${TUNNELS.shop}.cfargotunnel.com`, { comment: "Shop server in the back office" }],
      ["CNAME", "orders", `${TUNNELS.shop}.cfargotunnel.com`],
      ["A", "staging", "198.51.100.11", { comment: "Staging" }],
      ["CNAME", "menu", "acme-bakery.pages.example"],
      ["A", "pos", "10.20.0.5", { proxied: false, ttl: 600, comment: "Till system, internal only" }],
      ...mail(name(z.bakery)),
      ["TXT", "@", '"stripe-verification=4f9d0demo21"', { ttl: 3600 }],
      ["SRV", "_sip._tls", "10 60 5061 sip.voip.example", { priority: 10, ttl: 3600 }],
      ["CAA", "@", '0 issue "pki.goog"', { ttl: 3600 }],
    ], now),
    [z.status]: records(z.status, name(z.status), [
      ["CNAME", "@", "acme.statuspage.example"],
      ["CNAME", "www", "acme-status.example"],
      ["TXT", "@", '"v=spf1 -all"', { ttl: 3600 }],
    ], now),
  };
  const zoneSettings = {
    [z.sam]: settings(),
    [z.notes]: settings({ ssl: "strict", min_tls_version: "1.2", early_hints: "on" }),
    [z.photos]: settings({ ssl: "flexible", always_use_https: "off", hotlink_protection: "on", browser_cache_ttl: 2678400 }),
    [z.bakery]: settings({ ssl: "strict", security_level: "high", "0rtt": "on", early_hints: "on", always_online: "on" }),
    [z.status]: settings({ cache_level: "basic", browser_cache_ttl: 0 }),
  };
  const dnssec = {
    [z.sam]: { status: "disabled" },
    [z.notes]: { status: "disabled" },
    [z.photos]: { status: "disabled" },
    [z.bakery]: { status: "active", ...dsRecord(name(z.bakery)) },
    [z.status]: { status: "disabled" },
  };
  const certificates = {
    [z.sam]: certs(name(z.sam), now),
    [z.notes]: certs(name(z.notes), now, "google", 74),
    [z.photos]: certs(name(z.photos), now, "lets_encrypt", 12),
    [z.bakery]: certs(name(z.bakery), now, "google", 48),
    [z.status]: certs(name(z.status), now, "lets_encrypt", 33),
  };
  const redirects = {
    [z.sam]: [
      redirect("6e1d0c2b3a4f45e6a7b8c9d0e1f2a3b4", "sam-builds.example", "/cv", "https://sam-builds.example/about#cv"),
      redirect("7f2e1d3c4b5a46f7b8c9d0e1f2a3b4c5", "old.sam-builds.example", null, "https://sam-builds.example", 301, true, "Old subdomain"),
    ],
    [z.bakery]: [
      redirect("8a3f2e4d5c6b47a8c9d0e1f2a3b4c5d6", "acme-bakery.example", "/order", "https://shop.acme-bakery.example/", 302),
      redirect("9b4a3f5e6d7c48b9d0e1f2a3b4c5d6e7", "acme-bakery.example", "/christmas", "https://acme-bakery.example/menu/christmas", 302, false, "Christmas menu (off until December)"),
      {
        id: "0c5b4a6f7e8d49c0e1f2a3b4c5d6e7f8", action: "redirect", enabled: true,
        expression: '(http.request.uri.path wildcard "/blog/*")', description: "Blog moved to the menu site",
        action_parameters: { from_value: { target_url: { expression: 'wildcard_replace(http.request.full_uri, "*/blog/*", "https://menu.acme-bakery.example/${2}")' }, status_code: 301, preserve_query_string: true } },
      },
    ],
  };
  const firewall = {
    [z.sam]: [
      { id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", description: "Block WordPress probes", expression: '(http.request.uri.path contains "/wp-login.php") or (http.request.uri.path contains "/xmlrpc.php")', action: "block", enabled: true },
    ],
    [z.bakery]: [
      { id: "b2c3d4e5f60718293a4b5c6d7e8f90a1", description: "Challenge admin from abroad", expression: '(http.request.uri.path contains "/admin") and (ip.src.country ne "NL")', action: "managed_challenge", enabled: true },
      { id: "c3d4e5f60718293a4b5c6d7e8f90a1b2", description: "Block bad bots", expression: '(http.user_agent contains "MJ12bot") or (http.user_agent contains "AhrefsBot")', action: "block", enabled: false },
    ],
  };
  const accessRules = {
    [z.sam]: [
      { id: "d4e5f60718293a4b5c6d7e8f90a1b2c3", mode: "block", configuration: { target: "ip", value: "203.0.113.66" }, notes: "Kept hammering /wp-login.php", created_on: ago(now, 12 * D), scope: { type: "zone" } },
    ],
    [z.bakery]: [
      { id: "e5f60718293a4b5c6d7e8f90a1b2c3d4", mode: "whitelist", configuration: { target: "ip", value: "198.51.100.200" }, notes: "Office", created_on: ago(now, 300 * D), scope: { type: "zone" } },
      { id: "f60718293a4b5c6d7e8f90a1b2c3d4e5", mode: "managed_challenge", configuration: { target: "asn", value: "AS64512" }, notes: "Scraper network", created_on: ago(now, 30 * D), scope: { type: "zone" } },
      { id: "0718293a4b5c6d7e8f90a1b2c3d4e5f6", mode: "challenge", configuration: { target: "country", value: "T1" }, notes: "Tor", created_on: ago(now, 500 * D), scope: { type: "account" } },
    ],
  };
  const tunnels = {
    [ACCOUNT_PERSONAL]: [{
      id: TUNNELS.home, name: "home-lab", status: "healthy", created_at: ago(now, 200 * D), remote_config: true,
      connections: [
        { colo_name: "ams01", client_id: "c0ffee01-aaaa-4bbb-8ccc-1234567890ab", client_version: "2026.11.1", opened_at: ago(now, 6 * D), origin_ip: "192.0.2.15" },
        { colo_name: "fra08", client_id: "c0ffee01-aaaa-4bbb-8ccc-1234567890ab", client_version: "2026.11.1", opened_at: ago(now, 6 * D), origin_ip: "192.0.2.15" },
      ],
      ingress: [
        { hostname: "home.sam-builds.example", service: "http://localhost:8123" },
        { hostname: "media.sam-builds.example", service: "http://localhost:8096" },
        { hostname: "git.sam-builds.example", service: "http://localhost:3000" },
        { service: "http_status:404" },
      ],
    }],
    [ACCOUNT_ACME]: [{
      id: TUNNELS.shop, name: "back-office", status: "degraded", created_at: ago(now, 700 * D), remote_config: false,
      connections: [
        { colo_name: "ams05", client_id: "b4ce0f11-1111-4222-8333-abcdefabcdef", client_version: "2025.4.0", opened_at: ago(now, 2 * D), origin_ip: "198.51.100.30" },
      ],
      ingress: [],
    }, {
      id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", name: "old-nas", status: "inactive", created_at: ago(now, 900 * D), remote_config: true, connections: [], ingress: [],
    }],
  };
  const registration = {
    [name(z.sam)]: rdap(name(z.sam), "Porkchop Registrar", "2019-04-02T12:00:00Z", ahead(now, 140 * D), ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"]),
    [name(z.notes)]: rdap(name(z.notes), "Example Names Ltd.", "2024-01-15T09:30:00Z", ahead(now, 26 * D), ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"]),
    // Still on the old name servers: domain info flags it.
    [name(z.photos)]: rdap(name(z.photos), "Example Names Ltd.", "2025-10-01T18:00:00Z", ahead(now, 285 * D), ["ns1.registrar-servers.example", "ns2.registrar-servers.example"]),
    [name(z.bakery)]: rdap(name(z.bakery), "Cloudflare, Inc.", "2012-06-20T08:00:00Z", ahead(now, 520 * D), ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"], true),
    [name(z.status)]: rdap(name(z.status), "Cloudflare, Inc.", "2026-05-23T14:00:00Z", ahead(now, 155 * D), ["ada.ns.cloudflare.com", "rob.ns.cloudflare.com"]),
  };
  const connections = [
    { id: 1, kind: "token", label: "Personal", detail: "API token, 3 domains", status: "ok", error: "", connected_at: ago(now, 120 * D), checked_at: ago(now, 2 * H), zones: [z.sam, z.notes, z.photos] },
    { id: 2, kind: "oauth", label: "Acme Co", detail: "Cloudflare sign-in, 2 domains", status: "ok", error: "", connected_at: ago(now, 60 * D), checked_at: ago(now, 2 * H), zones: [z.bakery, z.status] },
  ];
  const templates = [
    {
      id: 1, name: "Mailhost mail", description: "MX, SPF and DMARC for Mailhost",
      records: [
        { type: "MX", name: "@", content: "route1.mx.mailhost.example", ttl: 3600, priority: 10 },
        { type: "MX", name: "@", content: "route2.mx.mailhost.example", ttl: 3600, priority: 20 },
        { type: "TXT", name: "@", content: '"v=spf1 include:_spf.mailhost.example ~all"', ttl: 3600 },
        { type: "TXT", name: "_dmarc", content: '"v=DMARC1; p=quarantine; rua=mailto:dmarc@{domain}"', ttl: 3600 },
      ],
      updated_at: ago(now, 40 * D),
    },
    {
      id: 2, name: "Pages site", description: "Point a subdomain at a Pages project",
      records: [{ type: "CNAME", name: "{sub}", content: "{sub}.pages.example", ttl: 1, proxied: true, comment: "Pages: {sub}" }],
      updated_at: ago(now, 9 * D),
    },
  ];
  const audit = [];
  const add = (msAgo, zoneId, action, detail, source = "web") => {
    const conn = zoneId ? connections.find(c => c.zones.includes(zoneId)) : null;
    audit.push({ at: ago(now, msAgo), zone: zoneId ? name(zoneId) : "", zone_id: zoneId || "", action, detail, source, connection: conn ? conn.label : "" });
  };
  add(60 * D, null, "connection.add", "Added Acme Co (Cloudflare sign-in, 2 domains)");
  add(40 * D, null, "template.save", "Created template Mailhost mail (4 records)");
  add(30 * D, z.bakery, "access_rule", "Added Managed challenge AS64512");
  add(12 * D, z.sam, "access_rule", "Added Block 203.0.113.66");
  add(9 * D, null, "template.save", "Created template Pages site (1 record)");
  add(6 * D, z.photos, "dns.create", "A old.lakehouse-photos.example → 198.51.100.44");
  add(5 * D, z.bakery, "setting", "security_level → high");
  add(3 * D, z.notes, "dns.update", "CNAME api.pocketnotes.example: content pocketnotes-api.hosting.example", "mcp");
  add(2 * D, z.sam, "purge", "URLs: https://sam-builds.example/styles.css");
  add(30 * H, z.bakery, "redirect", "Added acme-bakery.example/order → https://shop.acme-bakery.example/");
  add(20 * H, z.sam, "dns.create", "CNAME blog.sam-builds.example → sam-builds.pages.example", "mcp");
  add(5 * H, z.bakery, "purge", "everything");
  audit.forEach((e, i) => { e.id = i + 1; });
  const recent = {
    [z.sam]: [{ id: 1, kind: "files", values: ["https://sam-builds.example/styles.css"], at: ago(now, 2 * D) }],
    [z.bakery]: [{ id: 2, kind: "prefixes", values: ["acme-bakery.example/menu"], at: ago(now, 4 * D) }],
  };
  return {
    created: iso(now), nextId: 100, zones, dns, settings: zoneSettings, dnssec, certificates, redirects, firewall,
    accessRules, fightMode: { [z.sam]: false, [z.notes]: true, [z.photos]: false, [z.status]: false },
    tunnels, registration, connections, pins: [z.bakery], templates, audit, recent,
  };
}

function dsRecord(name) {
  return {
    ds: `${name}. 3600 IN DS 2371 13 2 4F1A2B9C8D7E6F5A4B3C2D1E0F9A8B7C6D5E4F3A2B1C0D9E8F7A6B5C4D3E2F1A`,
    digest: "4F1A2B9C8D7E6F5A4B3C2D1E0F9A8B7C6D5E4F3A2B1C0D9E8F7A6B5C4D3E2F1A",
    digest_type: "SHA256", algorithm: "13", key_tag: 2371,
    public_key: "mdsswUyr3DPW132mOi8V9xESWE8jTo0dxCjjnopKl+GqJxpVXckHAeF+KkxLbxILfDLUT0rAK9iUzy1L53eKGQ==",
    flags: 257,
  };
}
