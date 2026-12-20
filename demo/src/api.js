// A stand-in for cf-dash's backend that runs in the browser. It answers the same paths with the
// same JSON shapes as src/cf_dash/routes, and keeps its state in localStorage (see store.js).
// When a route changes on the server, change it here too.

import { load, save, uid } from "./store.js";
import { statusPage } from "./data.js";
import { analytics, events } from "./generate.js";

const STATUS_PAGE = "https://www.cloudflarestatus.com";
const DEMO_NO_TOKENS = "The demo can't connect a real Cloudflare account. Use Reset to bring back the sample accounts.";
const TOKEN_URL = "https://dash.cloudflare.com/profile/api-tokens";

// ---------- plumbing ----------

class HttpError extends Error {
  constructor(status, detail, extra = {}) {
    super(detail);
    this.status = status;
    this.body = { detail, ...extra };
  }
}

/** A non-JSON answer, e.g. a file download. */
export class Raw {
  constructor(text, type, filename) {
    Object.assign(this, { text, type, filename });
  }
}

const fail = (status, detail, extra) => { throw new HttpError(status, detail, extra); };
// Cloudflare refusing something: the backend passes its message on as a 400 with code "cloudflare".
const cfFail = (message, status = 400) => fail(status, message, { code: "cloudflare" });
let current = { method: "GET", path: "" };
const invalid = (key, message) =>
  fail(400, `Validation failed for ${current.method} /api/${current.path}`, { extra: [{ message, key, source: "body" }] });

const routes = [];
function route(method, pattern, handler, { write = method !== "GET" } = {}) {
  const regex = new RegExp("^" + pattern
    .replace(/:(zone|rec|rule)\b/g, "(?<$1>[0-9a-f]{32})")
    .replace(/:(id)\b/g, "(?<$1>[1-9][0-9]*)") + "$");
  routes.push({ method, regex, handler, write });
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason ?? new DOMException("Aborted", "AbortError")); }, { once: true });
});

/** Answer one API call. `path` is relative to api/, e.g. "zones/<id>/dns". */
export async function handle(method, path, query, body, signal) {
  await wait(120 + Math.random() * 220, signal);
  const state = load();
  current = { method, path };
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.regex.exec(path);
    if (!m) continue;
    try {
      const result = await r.handler({ state, params: m.groups || {}, query, body: body ?? {} });
      if (r.write) save(state);
      return { status: 200, body: result };
    } catch (err) {
      if (err instanceof HttpError) {
        if (r.write) save(state); // logged changes in a partly failed bulk run still count
        return { status: err.status, body: err.body };
      }
      console.error("demo API", method, path, err);
      return { status: 500, body: { detail: "Internal Server Error" } };
    }
  }
  return { status: 404, body: { detail: "Not Found" } };
}

// ---------- small helpers, mirroring the Python ones ----------

const now = () => new Date();
const isoNow = () => now().toISOString();
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// How Python's f-strings print a value, so audit details read the same as the real app's.
const py = (v) => (v === true ? "True" : v === false ? "False" : v == null ? "None" : String(v));
const nextId = (state) => ++state.nextId;
const clone = (v) => structuredClone(v);
const str = (v) => (typeof v === "string" ? v : "");

function qualify(name, zone) {
  name = name.trim().replace(/\.$/, "");
  if (name === "" || name === "@") return zone;
  if (name === zone || name.endsWith("." + zone)) return name;
  return `${name}.${zone}`;
}
const fill = (text, zone, sub = "") => text.replaceAll("{domain}", zone).replaceAll("{sub}", sub);
const summary = (rec) => `${rec.type} ${rec.name} → ${rec.content}`;

// ---------- connections and zones ----------

function describeConnection(c) {
  const { zones, ...out } = c;
  return out;
}

function connection(state, id) {
  const c = state.connections.find(x => x.id === +id);
  if (!c) fail(404, "No such connection", { code: "unknown_connection" });
  return c;
}

function owner(state, zoneId) {
  if (!state.connections.length) fail(409, "Not connected to Cloudflare", { code: "not_connected" });
  const conn = state.connections.find(c => c.zones.includes(zoneId));
  if (!conn || !state.zones[zoneId]) fail(404, "None of your connections can see that domain", { code: "unknown_zone" });
  return conn;
}

function entry(state, zoneId) {
  const conn = owner(state, zoneId);
  return { ...clone(state.zones[zoneId]), connection_id: conn.id, connection_label: conn.label, pinned: state.pins.includes(zoneId) };
}

function zoneList(state) {
  if (!state.connections.length) fail(409, "Not connected to Cloudflare", { code: "not_connected" });
  const out = [];
  const seen = new Set();
  for (const c of state.connections) for (const id of c.zones) {
    if (seen.has(id) || !state.zones[id]) continue;
    seen.add(id);
    out.push(entry(state, id));
  }
  const pinned = out.filter(z => z.pinned), rest = out.filter(z => !z.pinned);
  return { zones: [...pinned, ...rest], errors: [] };
}

function zoneName(state, zoneId) {
  owner(state, zoneId);
  return state.zones[zoneId].name;
}

function log(state, zone, action, detail, { connection } = {}) {
  let zone_id = "", label = "";
  if (zone) {
    const id = Object.keys(state.zones).find(k => state.zones[k].name === zone);
    const conn = id && state.connections.find(c => c.zones.includes(id));
    if (id && conn) [zone_id, label] = [id, conn.label];
  }
  const id = state.audit.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  state.audit.push({
    id, at: isoNow(), zone, zone_id, action, detail: detail.slice(0, 2000), source: "web",
    connection: (connection ?? label).slice(0, 100),
  });
}

function removeConnection(state, conn) {
  state.connections = state.connections.filter(c => c !== conn);
  // Zone links (and their pins) go with the connection, as in the database.
  state.pins = state.pins.filter(id => state.connections.some(c => c.zones.includes(id)));
  log(state, "", "connection.remove", `Removed ${conn.label}`, { connection: conn.label });
}

route("GET", "connection", ({ state }) => ({
  connected: state.connections.length > 0,
  connections: state.connections.map(describeConnection),
  oauth_available: false,
  token_url: TOKEN_URL,
}));
route("POST", "connection/token", () => fail(403, DEMO_NO_TOKENS, { code: "demo" }));
route("PUT", "connections/:id/token", () => fail(403, DEMO_NO_TOKENS, { code: "demo" }));
route("DELETE", "connection", ({ state }) => {
  for (const c of [...state.connections]) removeConnection(state, c);
  return { ok: true };
});
route("PATCH", "connections/:id", ({ state, params, body }) => {
  const c = connection(state, params.id);
  const label = str(body.label).trim();
  if (!label || label.length > 80) invalid("label", "Expected `str` of length between 1 and 80");
  if (label !== c.label) {
    const old = c.label;
    c.label = label;
    log(state, "", "connection.rename", `${old} → ${label}`, { connection: label });
  }
  return describeConnection(c);
});
route("POST", "connections/:id/check", ({ state, params }) => {
  const c = connection(state, params.id);
  Object.assign(c, {
    status: "ok", error: "", checked_at: isoNow(),
    detail: `${c.kind === "token" ? "API token" : "Cloudflare sign-in"}, ${plural(c.zones.length, "domain")}`,
  });
  return describeConnection(c);
});
route("DELETE", "connections/:id", ({ state, params }) => {
  removeConnection(state, connection(state, params.id));
  return { ok: true };
});

route("GET", "zones", ({ state }) => zoneList(state));
route("GET", "zones/:zone", ({ state, params }) => entry(state, params.zone));
route("PUT", "zones/:zone/pin", ({ state, params, body }) => {
  owner(state, params.zone);
  state.pins = state.pins.filter(id => id !== params.zone);
  if (body.pinned) state.pins.push(params.zone);
  return { ok: true };
});
route("GET", "zones/:zone/registration", ({ state, params }) =>
  clone(state.registration[zoneName(state, params.zone)] || { found: false, statuses: [], name_servers: [] }));
route("PATCH", "zones/:zone/pause", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  const z = state.zones[params.zone];
  z.paused = !!body.paused;
  z.modified_on = isoNow();
  log(state, name, "zone", body.paused ? "Cloudflare paused" : "Cloudflare resumed");
  return clone(z);
});

// ---------- DNS ----------

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^(?=.*:)[0-9a-f:.]{2,45}$/i;
const PROXIABLE = ["A", "AAAA", "CNAME"];

function checkRecordFields(rec, partial = false) {
  const has = (k) => !partial || rec[k] !== undefined;
  if (has("type") && !/^[A-Z]{1,10}$/.test(str(rec.type))) invalid("type", "Expected `str` matching regex '^[A-Z]{1,10}$'");
  if (has("name") && !(str(rec.name).length >= 1 && rec.name.length <= 255)) invalid("name", "Expected `str` of length between 1 and 255");
  if (has("content") && !(str(rec.content).length >= 1 && rec.content.length <= 4096)) invalid("content", "Expected `str` of length between 1 and 4096");
  if (rec.ttl != null && !(Number.isInteger(rec.ttl) && rec.ttl >= 1 && rec.ttl <= 86400)) invalid("ttl", "Expected `int` between 1 and 86400");
  if (rec.priority != null && !(Number.isInteger(rec.priority) && rec.priority >= 0 && rec.priority <= 65535)) invalid("priority", "Expected `int` between 0 and 65535");
  if (rec.comment != null && str(rec.comment).length > 500) invalid("comment", "Expected `str` of length at most 500");
}

// What Cloudflare itself would refuse. Returns an error message or "".
function cloudflareRefuses(rec, others) {
  if (rec.type === "A" && !IPV4.test(rec.content)) return "Content for A record is invalid. Must be a valid IPv4 address";
  if (rec.type === "AAAA" && !IPV6.test(rec.content)) return "Content for AAAA record is invalid. Must be a valid IPv6 address";
  if (rec.proxied && !PROXIABLE.includes(rec.type)) return `${rec.type} records cannot be proxied.`;
  if (rec.ttl !== 1 && rec.ttl < 60) return "TTL must be between 60 and 86400 seconds, or 1 for Automatic.";
  if (["MX", "SRV", "URI"].includes(rec.type) && rec.priority == null) return `${rec.type} records need a priority.`;
  const same = others.filter(o => o.id !== rec.id && o.name.toLowerCase() === rec.name.toLowerCase());
  if (same.some(o => o.type === rec.type && o.content === rec.content)) return "An identical record already exists.";
  if (rec.type === "CNAME" && same.length) return "An A, AAAA, or CNAME record with that host already exists.";
  if (same.some(o => o.type === "CNAME")) return "A CNAME record with that host already exists.";
  return "";
}

function makeRecord(state, zoneId, body) {
  checkRecordFields(body);
  const zone = state.zones[zoneId].name;
  const list = state.dns[zoneId];
  const proxiable = PROXIABLE.includes(body.type);
  const rec = {
    id: uid(), type: body.type, name: qualify(body.name, zone), content: body.content.trim(),
    ttl: body.proxied ? 1 : (body.ttl ?? 1), proxied: !!body.proxied, proxiable,
    ...(body.priority != null && { priority: body.priority }),
    ...(body.comment ? { comment: body.comment } : {}),
    modified_on: isoNow(),
  };
  const refused = cloudflareRefuses(rec, list);
  if (refused) cfFail(refused);
  list.push(rec);
  return rec;
}

function changeRecord(state, zoneId, recordId, change) {
  const list = state.dns[zoneId];
  const rec = list.find(r => r.id === recordId);
  if (!rec) cfFail("Record does not exist.", 404);
  const zone = state.zones[zoneId].name;
  const next = { ...rec, ...change };
  if (change.name !== undefined) next.name = qualify(change.name, zone);
  if (change.type !== undefined) next.proxiable = PROXIABLE.includes(next.type);
  if (next.proxied) next.ttl = 1;
  if (change.comment === "") delete next.comment;
  const refused = cloudflareRefuses(next, list);
  if (refused) cfFail(refused);
  next.modified_on = isoNow();
  Object.assign(rec, next);
  if (next.comment === undefined) delete rec.comment;
  return rec;
}

function dropRecord(state, zoneId, recordId) {
  const list = state.dns[zoneId];
  const rec = list.find(r => r.id === recordId);
  if (!rec) cfFail("Record does not exist.", 404);
  list.splice(list.indexOf(rec), 1);
  return rec;
}

route("GET", "zones/:zone/dns", ({ state, params }) => {
  owner(state, params.zone);
  return clone(state.dns[params.zone]);
});
route("POST", "zones/:zone/dns", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  const rec = makeRecord(state, params.zone, body);
  log(state, name, "dns.create", summary(rec));
  return clone(rec);
});
route("PATCH", "zones/:zone/dns/:rec", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  checkRecordFields(body, true);
  const change = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null && v !== undefined));
  if (!Object.keys(change).length) fail(400, "Nothing to change");
  const rec = changeRecord(state, params.zone, params.rec, change);
  const detail = Object.entries(change).map(([k, v]) => `${k} ${py(v)}`).join(", ");
  log(state, name, "dns.update", `${rec.type} ${rec.name}: ${detail}`);
  return clone(rec);
});
route("DELETE", "zones/:zone/dns/:rec", ({ state, params }) => {
  const name = zoneName(state, params.zone);
  const old = dropRecord(state, params.zone, params.rec);
  log(state, name, "dns.delete", summary(old));
  return { ok: true };
});

function bindExport(zone, records) {
  const lines = [
    `;;`, `;; Domain:     ${zone}.`, `;; Exported:   ${isoNow().replace("T", " ").slice(0, 19)}`, `;;`,
    `;; This file is intended for use for informational and archival`,
    `;; purposes ONLY and MUST be edited before use on a production`,
    `;; DNS server.`, `;;`, "",
    `$ORIGIN ${zone}.`, `@\t3600\tIN\tSOA\tada.ns.cloudflare.com. dns.cloudflare.com. 2052406188 10000 2400 604800 3600`, "",
  ];
  const order = ["NS", "A", "AAAA", "CNAME", "MX", "SRV", "TXT", "CAA"];
  const sorted = [...records].sort((a, b) => (order.indexOf(a.type) - order.indexOf(b.type)) || a.name.localeCompare(b.name));
  let type = "";
  for (const r of sorted) {
    if (r.type !== type) { type = r.type; lines.push("", `;; ${type} Records`); }
    const content = ["CNAME", "MX", "NS"].includes(r.type) ? `${r.content}.` : r.content;
    const value = r.priority != null && r.type === "MX" ? `${r.priority} ${content}` : content;
    const tags = [r.proxied ? "cf_tags=cf-proxied:true" : "cf_tags=cf-proxied:false"].filter(() => r.proxiable);
    lines.push(`${r.name}.\t${r.ttl}\tIN\t${r.type}\t${value}${tags.length ? " ; " + tags.join(" ") : ""}`);
  }
  return lines.join("\n") + "\n";
}

function parseBind(text, zone) {
  let origin = zone, ttl = 3600;
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const proxiedTag = /cf-proxied:true/.test(raw);
    const line = raw.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$).*$/, "").trim();
    if (!line) continue;
    if (line.startsWith("$ORIGIN")) { origin = line.split(/\s+/)[1].replace(/\.$/, ""); continue; }
    if (line.startsWith("$TTL")) { ttl = +line.split(/\s+/)[1] || ttl; continue; }
    const m = /^(\S+)\s+(?:(\d+)\s+)?(?:IN\s+)?([A-Z]+)\s+(.+)$/i.exec(line);
    if (!m) continue;
    const [, name, recTtl, type, rest] = m;
    const t = type.toUpperCase();
    if (["SOA", "NS"].includes(t)) continue;
    let content = rest.trim(), priority;
    if (t === "MX") [priority, content] = [+content.split(/\s+/)[0], content.split(/\s+/).slice(1).join(" ")];
    if (["CNAME", "MX"].includes(t)) content = content.replace(/\.$/, "");
    const full = name === "@" ? origin : name.endsWith(".") ? name.slice(0, -1) : `${name}.${origin}`;
    out.push({ type: t, name: full, content, ttl: +(recTtl || ttl), priority, proxiedTag });
  }
  return out;
}

route("GET", "zones/:zone/export", ({ state, params }) => {
  const name = zoneName(state, params.zone);
  return new Raw(bindExport(name, state.dns[params.zone]), "text/plain; charset=utf-8", `${name}.zone.txt`);
}, { write: false });
route("POST", "zones/:zone/import", async ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  const file = body instanceof FormData ? body.get("file") : null;
  if (!file || typeof file.text !== "function") invalid("file", "Expected a file");
  if (file.size > 1_000_000) fail(413, "That file is over 1 MB");
  const proxied = body.get("proxied") === "true";
  const parsed = parseBind(await file.text(), name);
  if (!parsed.length) cfFail("No records found in the file. Is it a BIND zone file?");
  let added = 0;
  for (const p of parsed) {
    try {
      makeRecord(state, params.zone, {
        type: p.type, name: p.name, content: p.content, ttl: p.ttl >= 60 ? p.ttl : 1,
        proxied: PROXIABLE.includes(p.type) && (proxied || p.proxiedTag), priority: p.priority,
      });
      added++;
    } catch { /* Cloudflare skips records it can't add, and says how many it kept */ }
  }
  log(state, name, "dns.import", `${added} of ${parsed.length} records added`);
  return { recs_added: added, total_records_parsed: parsed.length };
});

// ---------- settings, cache, SSL ----------

const SETTINGS = new Set([
  "ssl", "always_use_https", "min_tls_version", "automatic_https_rewrites", "tls_1_3", "security_level",
  "development_mode", "cache_level", "browser_cache_ttl", "ipv6", "browser_check", "email_obfuscation",
  "hotlink_protection", "brotli", "early_hints", "http3", "0rtt", "always_online",
]);

function devModeLeft(s) {
  if (s.id !== "development_mode" || s.value !== "on" || !s.on_until) return s;
  const left = Math.round((Date.parse(s.on_until) - Date.now()) / 1000);
  if (left <= 0) {
    s.value = "off";
    delete s.on_until;
  }
  const { on_until, ...out } = s;
  return left > 0 ? { ...out, time_remaining: left } : out;
}

route("GET", "zones/:zone/settings", ({ state, params }) => {
  owner(state, params.zone);
  return Object.fromEntries(state.settings[params.zone].filter(s => SETTINGS.has(s.id)).map(s => [s.id, devModeLeft(s)]));
}, { write: true });
route("PATCH", "zones/:zone/settings/:key".replace(":key", "(?<key>[a-z0-9_]+)"), ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  if (!SETTINGS.has(params.key)) fail(404, "Unknown setting");
  if (!["string", "number", "boolean"].includes(typeof body.value)) invalid("value", "Expected `str | int | bool`");
  const s = state.settings[params.zone].find(x => x.id === params.key);
  s.value = body.value;
  if (s.id === "development_mode") {
    if (s.value === "on") s.on_until = new Date(Date.now() + 3 * 3600e3).toISOString();
    else delete s.on_until;
  }
  log(state, name, "setting", `${params.key} → ${py(body.value)}`);
  return devModeLeft(clone(s));
});

const PURGE_LABELS = { files: "URLs", hosts: "Hostnames", prefixes: "Prefixes", tags: "Cache tags" };
const PURGE_CHECK = {
  files: (v) => /^https?:\/\/\S+$/.test(v),
  hosts: (v) => /^(?=.{1,253}$)([A-Za-z0-9_*]([A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?\.)+[A-Za-z0-9-]{2,63}$/.test(v),
  prefixes: (v) => !/^https?:\/\//.test(v) && /^[A-Za-z0-9.-]+\.[A-Za-z0-9-]{2,63}(\/\S*)?$/.test(v),
  tags: (v) => /^[^\s,]{1,1024}$/.test(v),
};
const purgeOptions = () => Object.entries(PURGE_LABELS).map(([kind, label]) => ({ kind, label, allowed: true, reason: "", limit: 30 }));

route("GET", "zones/:zone/purge", ({ state, params }) => {
  owner(state, params.zone);
  const recent = (state.recent[params.zone] || []).slice().sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8);
  return { plan: state.zones[params.zone].plan.name, options: purgeOptions(), recent };
});
route("POST", "zones/:zone/purge", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  if (body.everything) {
    log(state, name, "purge", "everything");
    return { ok: true };
  }
  const given = Object.keys(PURGE_LABELS).filter(k => Array.isArray(body[k]) && body[k].length);
  for (const k of given) if (body[k].length > 30) invalid(k, "Expected `array` of length <= 30");
  if (given.length !== 1) fail(400, "Purge one kind of thing at a time");
  const kind = given[0], label = PURGE_LABELS[kind].toLowerCase();
  const values = [...new Set(body[kind].map(v => str(v).trim()).filter(Boolean))];
  if (!values.length) fail(400, `Give at least one of: ${label}`);
  const bad = values.filter(v => !PURGE_CHECK[kind](v));
  if (bad.length) fail(400, `Not valid ${label}: ${bad.slice(0, 3).join(", ")}`);
  const list = (state.recent[params.zone] ||= []);
  const same = list.find(r => r.kind === kind && JSON.stringify(r.values) === JSON.stringify(values));
  if (same) same.at = isoNow();
  else {
    list.push({ id: nextId(state), kind, values, at: isoNow() });
    list.sort((a, b) => (a.at < b.at ? 1 : -1));
    list.splice(8);
  }
  log(state, name, "purge", `${PURGE_LABELS[kind]}: ${values.join(", ")}`);
  return { ok: true };
});

route("GET", "zones/:zone/certificates", ({ state, params }) => {
  owner(state, params.zone);
  return clone(state.certificates[params.zone] || []);
});
route("GET", "zones/:zone/dnssec", ({ state, params }) => {
  owner(state, params.zone);
  return clone(state.dnssec[params.zone]);
});
route("PATCH", "zones/:zone/dnssec", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  const on = !!body.enabled;
  const was = state.dnssec[params.zone];
  if (on) {
    const keyTag = 1000 + (parseInt(params.zone.slice(0, 4), 16) % 60000);
    const digest = (params.zone + params.zone).slice(0, 64).toUpperCase();
    state.dnssec[params.zone] = was.status === "active" ? was : {
      status: "pending", ds: `${name}. 3600 IN DS ${keyTag} 13 2 ${digest}`, digest, digest_type: "SHA256",
      algorithm: "13", key_tag: keyTag, flags: 257,
      public_key: "oJMRESz5E4gYzS/q6XDrvU1qMPYIjCWzJaOau8XNEZeqCYKD5ar0IRd8KqXXFJkqmVfRvMGPmM1x8fGAa2XhSA==",
    };
  } else {
    state.dnssec[params.zone] = { status: "disabled" };
  }
  log(state, name, "setting", `dnssec → ${on ? "on" : "off"}`);
  return clone(state.dnssec[params.zone]);
});

// ---------- WAF rules and redirects ----------

route("GET", "zones/:zone/firewall", ({ state, params }) => {
  owner(state, params.zone);
  return clone(state.firewall[params.zone] || []);
});
route("POST", "zones/:zone/firewall", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  if (!str(body.description)) invalid("description", "Expected `str` of length >= 1");
  if (!str(body.expression) || body.expression.length > 4096) invalid("expression", "Expected `str` of length between 1 and 4096");
  if (!["managed_challenge", "block"].includes(body.action)) invalid("action", "Expected `str` in ('managed_challenge', 'block')");
  if (typeof body.enabled !== "boolean") invalid("enabled", "Expected `bool`");
  const rules = (state.firewall[params.zone] ||= []);
  const rule = { description: body.description, expression: body.expression, action: body.action, enabled: body.enabled };
  if (body.id) {
    const found = rules.find(r => r.id === body.id);
    if (!found) cfFail("Rule no longer exists", 404);
    Object.assign(found, rule);
  } else {
    rules.push({ id: uid(), ...rule });
  }
  log(state, name, "firewall", `${body.description} · ${body.action} · enabled=${py(body.enabled)}`);
  return { ok: true };
});

const SIMPLE = /^\(?http\.host eq "(?<host>[^"\\]+)"(?: and http\.request\.uri\.path eq "(?<path>[^"\\]+)")?\)?$/;

function describeRedirect(rule) {
  const fv = rule.action_parameters?.from_value;
  const target = fv?.target_url?.value ?? null;
  const m = SIMPLE.exec(rule.expression.trim());
  const simple = m && fv && target ? {
    host: m.groups.host, target, path: m.groups.path ?? null, status_code: fv.status_code ?? 301,
    preserve_query: !!fv.preserve_query_string, description: rule.description || "", enabled: rule.enabled !== false,
  } : null;
  return {
    id: rule.id ?? null, description: rule.description || "", enabled: rule.enabled !== false, expression: rule.expression,
    simple, target: target || fv?.target_url?.expression || null, status_code: fv ? (fv.status_code ?? 301) : null,
  };
}

function checkRedirect(r) {
  if (!/^[A-Za-z0-9*.-]{1,253}$/.test(str(r.host))) invalid("host", "Expected `str` matching regex '^[A-Za-z0-9*.-]{1,253}$'");
  if (!/^https?:\/\/\S+$/.test(str(r.target)) || r.target.length > 2000) invalid("target", "Expected `str` matching regex '^https?://\\S+$'");
  if (r.path != null && !/^\/[^"\\\s]{0,1000}$/.test(str(r.path))) invalid("path", "Expected `str` matching regex '^/[^\"\\\\\\s]{0,1000}$'");
  const code = r.status_code ?? 301;
  if (!(Number.isInteger(code) && code >= 301 && code <= 308)) invalid("status_code", "Expected `int` between 301 and 308");
}

function toRule(r, id) {
  const parts = [`http.host eq "${r.host}"`];
  if (r.path) parts.push(`http.request.uri.path eq "${r.path}"`);
  return {
    id: id || uid(), action: "redirect", expression: "(" + parts.join(" and ") + ")",
    description: r.description || `${r.host}${r.path || ""} → ${r.target}`, enabled: r.enabled !== false,
    action_parameters: { from_value: { target_url: { value: r.target }, status_code: r.status_code ?? 301, preserve_query_string: r.preserve_query !== false } },
  };
}

const redirectsOf = (state, zone) => (state.redirects[zone] ||= []);
route("GET", "zones/:zone/redirects", ({ state, params }) => {
  owner(state, params.zone);
  return redirectsOf(state, params.zone).map(describeRedirect);
});
route("POST", "zones/:zone/redirects", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  checkRedirect(body);
  redirectsOf(state, params.zone).push(toRule(body));
  log(state, name, "redirect", `Added ${body.host}${body.path || ""} → ${body.target}`);
  return redirectsOf(state, params.zone).map(describeRedirect);
});
route("PATCH", "zones/:zone/redirects/:rule", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  const rules = redirectsOf(state, params.zone);
  const i = rules.findIndex(r => r.id === params.rule);
  if (i < 0) fail(404, "No such redirect");
  checkRedirect(body);
  rules[i] = toRule(body, params.rule);
  log(state, name, "redirect", `Edited ${body.host}${body.path || ""} → ${body.target}`);
  return rules.map(describeRedirect);
});
route("DELETE", "zones/:zone/redirects/:rule", ({ state, params }) => {
  const name = zoneName(state, params.zone);
  const rules = redirectsOf(state, params.zone);
  const gone = rules.find(r => r.id === params.rule);
  if (!gone) fail(404, "No such redirect");
  rules.splice(rules.indexOf(gone), 1);
  log(state, name, "redirect", `Deleted ${gone.description || gone.expression}`);
  return rules.map(describeRedirect);
});

// ---------- security ----------

const MODE_NAMES = { whitelist: "Allow", block: "Block", challenge: "Interactive challenge", js_challenge: "JS challenge", managed_challenge: "Managed challenge" };
const ruleSummary = (rule) => `${MODE_NAMES[rule.mode] || rule.mode} ${rule.configuration.value}`;

function ipv4Network(value) {
  const [ip, bits] = value.split("/");
  if (!IPV4.test(ip) || !/^\d{1,2}$/.test(bits) || +bits > 32) return null;
  const n = ip.split(".").reduce((a, b) => (a << 8) + +b, 0) >>> 0;
  const mask = +bits === 0 ? 0 : (~0 << (32 - +bits)) >>> 0;
  const net = (n & mask) >>> 0;
  return { text: [24, 16, 8, 0].map(s => (net >>> s) & 255).join(".") + "/" + bits, bits: +bits, version: 4 };
}

function ipv6Network(value) {
  const [ip, bits] = value.split("/");
  if (!IPV6.test(ip) || !/^\d{1,3}$/.test(bits) || +bits > 128) return null;
  return { text: `${ip.toLowerCase()}/${bits}`, bits: +bits, version: 6 };
}

// src/cf_dash/routes/security.py normalise(): what kind of value this is, checked.
function normalise(target, raw) {
  const value = raw.trim();
  if ((target == null || target === "ip" || target === "ip6") && !value.includes("/")) {
    if (IPV4.test(value)) return ["ip", value];
    if (IPV6.test(value)) return ["ip6", value.toLowerCase()];
    if (target === "ip" || target === "ip6") fail(400, `${value} isn't an IP address`);
  }
  if ((target == null || target === "ip_range") && value.includes("/")) {
    const net = ipv4Network(value) || ipv6Network(value);
    if (!net) fail(400, `${value} isn't an IP range`);
    const allowed = net.version === 4 ? [16, 24] : [32, 48, 64];
    if (!allowed.includes(net.bits)) fail(400, `Cloudflare accepts IPv${net.version} ranges of ${allowed.map(n => "/" + n).join(" or ")}`);
    return ["ip_range", net.text];
  }
  const asn = /^(?:AS)?(\d{1,10})$/i.exec(value);
  if ((target == null || target === "asn") && asn) return ["asn", `AS${asn[1]}`];
  if ((target == null || target === "country") && /^[A-Z]{2}$/.test(value.toUpperCase())) return ["country", value.toUpperCase()];
  fail(400, `Use an IP, a range like 192.0.2.0/24, an ASN like AS13335 or a country code like NL, not ${value}`);
}

const MODES = Object.keys(MODE_NAMES);
const rulesOf = (state, zone) => (state.accessRules[zone] ||= []);

route("GET", "zones/:zone/access-rules", ({ state, params }) => {
  owner(state, params.zone);
  return clone(rulesOf(state, params.zone));
});
route("POST", "zones/:zone/access-rules", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  if (!MODES.includes(body.mode)) invalid("mode", "Expected a valid mode");
  if (!str(body.value) || body.value.length > 100) invalid("value", "Expected `str` of length between 1 and 100");
  if (str(body.notes).length > 500) invalid("notes", "Expected `str` of length at most 500");
  const [target, value] = normalise(body.target ?? null, body.value);
  const list = rulesOf(state, params.zone);
  if (list.some(r => r.configuration.value === value)) cfFail("firewallaccessrules.api.duplicate_of_existing");
  const rule = { id: uid(), mode: body.mode, configuration: { target, value }, notes: str(body.notes), created_on: isoNow(), scope: { type: "zone" } };
  list.unshift(rule);
  log(state, name, "access_rule", `Added ${ruleSummary(rule)}`);
  return clone(rule);
});
route("PATCH", "zones/:zone/access-rules/:rule", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  if (!MODES.includes(body.mode)) invalid("mode", "Expected a valid mode");
  const rule = rulesOf(state, params.zone).find(r => r.id === params.rule);
  if (!rule) cfFail("Access rule not found", 404);
  if (rule.scope.type !== "zone") fail(400, "This rule belongs to the account. Change it there.");
  Object.assign(rule, { mode: body.mode, notes: str(body.notes) });
  log(state, name, "access_rule", `Edited ${ruleSummary(rule)}`);
  return clone(rule);
});
route("DELETE", "zones/:zone/access-rules/:rule", ({ state, params }) => {
  const name = zoneName(state, params.zone);
  const list = rulesOf(state, params.zone);
  const gone = list.find(r => r.id === params.rule);
  if (!gone) fail(404, "No such rule");
  if (gone.scope.type !== "zone") fail(400, "This rule belongs to the account. Change it there.");
  list.splice(list.indexOf(gone), 1);
  log(state, name, "access_rule", `Deleted ${ruleSummary(gone)}`);
  return { ok: true };
});

function bots(state, zoneId) {
  const z = state.zones[zoneId];
  const plan = z.plan.legacy_id;
  if (plan === "pro" || plan === "business") return { plan: z.plan.name, kind: "super", enabled: null, note: "Super Bot Fight Mode replaces Bot Fight Mode on this plan." };
  if (plan === "enterprise") return { plan: z.plan.name, kind: "enterprise", enabled: null, note: "Bot Management is configured on Cloudflare." };
  return { plan: z.plan.name, kind: "fight_mode", enabled: !!state.fightMode[zoneId], note: "" };
}
route("GET", "zones/:zone/bots", ({ state, params }) => {
  owner(state, params.zone);
  return bots(state, params.zone);
});
route("PUT", "zones/:zone/bots", ({ state, params, body }) => {
  const name = zoneName(state, params.zone);
  const z = state.zones[params.zone];
  if (!["free", ""].includes(z.plan.legacy_id)) fail(400, `Bot Fight Mode isn't available on the ${z.plan.name} plan`);
  state.fightMode[params.zone] = !!body.enabled;
  log(state, name, "setting", `bot fight mode → ${body.enabled ? "on" : "off"}`);
  return bots(state, params.zone);
});

route("GET", "zones/:zone/security-events", ({ state, params }) => {
  owner(state, params.zone);
  const zone = state.zones[params.zone];
  const settings = Object.fromEntries(state.settings[params.zone].map(s => [s.id, s.value]));
  const custom = state.firewall[params.zone] || [];
  const names = Object.fromEntries(custom.filter(r => r.description).map(r => [r.id, r.description]));
  return events(zone, settings, custom, rulesOf(state, params.zone), state.fightMode[params.zone])
    .map(e => (e.source === "firewallCustom" ? { ...e, rule_name: names[e.ruleId] || "" } : e));
});

route("GET", "zones/:zone/analytics", ({ state, params, query }) => {
  owner(state, params.zone);
  const days = query.has("days") ? Number(query.get("days")) : 7;
  if (!Number.isInteger(days) || days < 1 || days > 30) fail(400, "Validation failed for GET /api/zones/analytics", { extra: [{ key: "days", message: "Expected `int` between 1 and 30" }] });
  return analytics(state.zones[params.zone].name, days);
});

// ---------- activity and audit ----------

const CATEGORIES = {
  dns: ["DNS", ["dns."]], settings: ["Settings", ["setting"]], cache: ["Cache", ["purge"]],
  security: ["Security", ["firewall", "access_rule"]], redirects: ["Redirects", ["redirect"]], domain: ["Domain", ["zone"]],
  connections: ["Connections", ["connection."]], templates: ["Templates", ["template."]],
};
const matchesPattern = (action, p) => (p.endsWith(".") ? action.startsWith(p) : action === p);
function categoryOf(action) {
  for (const [key, [, patterns]] of Object.entries(CATEGORIES)) if (patterns.some(p => matchesPattern(action, p))) return key;
  return "other";
}
const newestFirst = (list) => [...list].sort((a, b) => b.id - a.id);

function auditFilter(query) {
  const get = (k) => (query.get(k) || "").trim() || null;
  const zone = get("zone"), source = get("source"), category = get("category"), connection = get("connection");
  const q = get("q")?.toLowerCase(), since = get("since"), until = get("until");
  if (category && !CATEGORIES[category]) fail(400, "Validation failed for GET /api/audit", { extra: [{ key: "category", message: "Invalid category" }] });
  return (e) => (zone == null || e.zone === (zone === "-" ? "" : zone))
    && (!source || e.source === source)
    && (!connection || e.connection === connection)
    && (!category || CATEGORIES[category][1].some(p => matchesPattern(e.action, p)))
    && (!q || [e.detail, e.zone, e.connection].some(v => v.toLowerCase().includes(q)))
    && (!since || Date.parse(e.at) >= Date.parse(since))
    && (!until || Date.parse(e.at) < Date.parse(until));
}

const auditEntry = (e) => ({ ...e, category: categoryOf(e.action) });

route("GET", "activity", ({ state, query }) => {
  const zone = query.get("zone");
  const limit = Math.min(500, Math.max(1, Number(query.get("limit") || 100)));
  return newestFirst(state.audit).filter(e => !zone || e.zone === zone).slice(0, limit)
    .map(({ at, zone, action, detail, source }) => ({ at, zone, action, detail, source }));
});
route("GET", "audit", ({ state, query }) => {
  const keep = auditFilter(query);
  const limit = Math.min(200, Math.max(1, Number(query.get("limit") || 50)));
  const before = query.get("before") ? Number(query.get("before")) : null;
  const rows = newestFirst(state.audit).filter(e => keep(e) && (before == null || e.id < before)).slice(0, limit + 1);
  const more = rows.length > limit;
  const page = rows.slice(0, limit);
  return { items: page.map(auditEntry), next_before: more && page.length ? page[page.length - 1].id : null };
});
route("GET", "audit/facets", ({ state }) => {
  const count = (key) => {
    const m = new Map();
    for (const e of state.audit) m.set(e[key], (m.get(e[key]) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const byCategory = new Map();
  for (const e of state.audit) { const k = categoryOf(e.action); byCategory.set(k, (byCategory.get(k) || 0) + 1); }
  const labels = { ...Object.fromEntries(Object.entries(CATEGORIES).map(([k, [l]]) => [k, l])), other: "Other" };
  const oldest = state.audit.reduce((m, e) => (!m || e.at < m ? e.at : m), null);
  return {
    total: state.audit.length, oldest,
    zones: count("zone").map(([z, n]) => ({ key: z || "-", label: z || "App-wide", count: n })),
    sources: count("source").map(([s, n]) => ({ key: s, label: s === "mcp" ? "MCP" : s[0].toUpperCase() + s.slice(1), count: n })),
    categories: [...byCategory].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: labels[k], count: n })),
    connections: count("connection").filter(([c]) => c).map(([c, n]) => ({ key: c, label: c, count: n })),
  };
});

const safeCell = (v) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvCell = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
route("GET", "audit/export", ({ state, query }) => {
  const keep = auditFilter(query);
  const rows = [["time (UTC)", "zone", "action", "detail", "source", "connection"]];
  for (const e of newestFirst(state.audit).filter(keep).slice(0, 20000)) {
    rows.push([e.at.replace("T", " ").slice(0, 19), ...[e.zone, e.action, e.detail, e.source, e.connection].map(safeCell)]);
  }
  const stamp = isoNow().slice(0, 10).replaceAll("-", "");
  return new Raw(rows.map(r => r.map(csvCell).join(",")).join("\r\n") + "\r\n", "text/csv; charset=utf-8", `cf-dash-audit-${stamp}.csv`);
});

// ---------- search and bulk ----------

route("GET", "search", ({ state, query }) => {
  const q = query.get("q") || "";
  if (q.length < 2 || q.length > 200) fail(400, "Validation failed for GET /api/search", { extra: [{ key: "q", message: "Expected `str` of length between 2 and 200" }] });
  const needle = q.trim().toLowerCase();
  const zones = zoneList(state).zones;
  const hits = [];
  for (const z of zones) for (const rec of state.dns[z.id]) {
    if (rec.name.toLowerCase().includes(needle) || rec.content.toLowerCase().includes(needle) || (rec.comment || "").toLowerCase().includes(needle)) {
      hits.push({ zone_id: z.id, zone_name: z.name, connection_label: z.connection_label, record: clone(rec) });
    }
  }
  const key = (h) => [h.record.name.toLowerCase().startsWith(needle) ? 0 : 1, h.zone_name, h.record.name, h.record.type];
  hits.sort((a, b) => compareTuples(key(a), key(b)));
  return { query: q, zones: zones.filter(z => z.name.toLowerCase().includes(needle)).slice(0, 20), records: hits.slice(0, 60), total_records: hits.length, unavailable: [] };
});

function compareTuples(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

const HEX32 = /^[0-9a-f]{32}$/;
function checkZoneIds(st, ids, key = "zone_ids") {
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(i => HEX32.test(i))) invalid(key, "Expected a list of 1 to 200 zone ids");
  const unique = [...new Set(ids)];
  for (const id of unique) owner(st, id);
  return unique;
}

const itemResult = (zone_id, zone_name, label, ok, { error = "", record_id = null, record = null, skipped = false } = {}) => ({
  zone_id, zone_name, label, ok, ...(error && { error }), ...(record_id && { record_id }), ...(record && { record: clone(record) }), ...(skipped && { skipped }),
});

// src/cf_dash/bulk.py run(): every job on its own, then one audit entry per success.
function runJobs(st, jobs) {
  const outcomes = jobs.map(job => job());
  for (const [result, change] of outcomes) if (change) log(st, result.zone_name, change.action, change.detail);
  const results = outcomes.map(([r]) => r);
  const skipped = results.filter(r => r.skipped).length;
  const ok = results.filter(r => r.ok).length - skipped;
  return { results, succeeded: ok, failed: results.length - ok - skipped, skipped };
}

const errorText = (err) => (err instanceof HttpError ? err.body.detail : String(err));

function createJob(st, zoneId, zoneName, body, note) {
  return () => {
    const label = `${body.type} ${body.name} → ${body.content}`;
    try {
      const rec = makeRecord(st, zoneId, body);
      return [itemResult(zoneId, zoneName, summary(rec), true, { record_id: rec.id, record: rec }), { action: "dns.create", detail: `${note}${summary(rec)}` }];
    } catch (err) {
      return [itemResult(zoneId, zoneName, label, false, { error: errorText(err) }), null];
    }
  };
}

function updateJob(st, zoneId, zoneName, recordId, change, note, expected = null) {
  return () => {
    let label = recordId;
    try {
      const current = st.dns[zoneId].find(r => r.id === recordId);
      if (current) label = summary(current);
      if (expected !== null && current && current.content !== expected) {
        return [itemResult(zoneId, zoneName, label, false, { error: "Changed since the preview, skipped", record_id: recordId }), null];
      }
      const rec = changeRecord(st, zoneId, recordId, change);
      const detail = Object.entries(change).map(([k, v]) => `${k} ${py(v)}`).join(", ");
      return [itemResult(zoneId, zoneName, summary(rec), true, { record_id: rec.id, record: rec }), { action: "dns.update", detail: `${note}${rec.type} ${rec.name}: ${detail}` }];
    } catch (err) {
      return [itemResult(zoneId, zoneName, label, false, { error: errorText(err), record_id: recordId }), null];
    }
  };
}

function deleteJob(st, zoneId, zoneName, recordId, note, expected = null) {
  return () => {
    let label = recordId;
    try {
      const current = st.dns[zoneId].find(r => r.id === recordId);
      if (!current) cfFail("Record does not exist.", 404);
      label = summary(current);
      if (expected !== null && current.content !== expected) {
        return [itemResult(zoneId, zoneName, label, false, { error: "Changed since the preview, skipped", record_id: recordId }), null];
      }
      dropRecord(st, zoneId, recordId);
      return [itemResult(zoneId, zoneName, label, true, { record_id: recordId }), { action: "dns.delete", detail: `${note}${label}` }];
    } catch (err) {
      return [itemResult(zoneId, zoneName, label, false, { error: errorText(err), record_id: recordId }), null];
    }
  };
}

const skippedJob = (zoneId, zoneName, label, reason) => () => [itemResult(zoneId, zoneName, label, true, { error: reason, skipped: true }), null];

route("POST", "zones/:zone/dns/bulk", ({ state: st, params, body }) => {
  const name = zoneName(st, params.zone);
  if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 500 || !body.ids.every(i => HEX32.test(i))) invalid("ids", "Expected a list of 1 to 500 record ids");
  if (!["delete", "proxy", "ttl"].includes(body.action)) invalid("action", "Expected `str` in ('delete', 'proxy', 'ttl')");
  const ids = [...new Set(body.ids)];
  let jobs;
  if (body.action === "delete") jobs = ids.map(id => deleteJob(st, params.zone, name, id, "Bulk: "));
  else {
    let change;
    if (body.action === "proxy") {
      if (body.proxied == null) fail(400, "Say whether to proxy");
      change = { proxied: body.proxied };
    } else {
      if (body.ttl == null) fail(400, "Pick a TTL");
      change = { ttl: body.ttl };
    }
    jobs = ids.map(id => updateJob(st, params.zone, name, id, change, "Bulk: "));
  }
  return runJobs(st, jobs);
});

route("POST", "dns/bulk-add", ({ state: st, body }) => {
  const zoneIds = checkZoneIds(st, body.zone_ids);
  if (!Array.isArray(body.records) || !body.records.length || body.records.length > 50) invalid("records", "Expected 1 to 50 records");
  body.records.forEach(r => checkRecordFields(r));
  const jobs = [];
  for (const id of zoneIds) {
    const zone = st.zones[id].name;
    for (const rec of body.records) {
      jobs.push(createJob(st, id, zone, { ...rec, name: qualify(fill(rec.name, zone), zone), content: fill(rec.content, zone) }, "Bulk add: "));
    }
  }
  return runJobs(st, jobs);
});

const replaced = (content, find, replace, mode) => (mode === "exact" ? replace : content.replaceAll(find, replace));
const recordMatches = (rec, find, mode, type) => (!type || rec.type === type) && (mode === "exact" ? rec.content === find : rec.content.toLowerCase().includes(find.toLowerCase()));

route("POST", "dns/find", ({ state: st, body }) => {
  if (!str(body.find) || body.find.length > 4096) invalid("find", "Expected `str` of length between 1 and 4096");
  const mode = body.mode || "exact";
  const zones = zoneList(st).zones.filter(z => body.zone_ids == null || body.zone_ids.includes(z.id));
  const found = [];
  for (const z of zones) for (const rec of st.dns[z.id]) {
    if (recordMatches(rec, body.find, mode, body.type)) {
      found.push({ zone_id: z.id, zone_name: z.name, connection_label: z.connection_label, record: clone(rec), new_content: body.replace == null ? null : replaced(rec.content, body.find, body.replace, mode) });
    }
  }
  found.sort((a, b) => compareTuples([a.zone_name, a.record.name, a.record.type], [b.zone_name, b.record.name, b.record.type]));
  return { matches: found, zones_searched: zones.length, unavailable: [] };
}, { write: false });

route("POST", "dns/apply", ({ state: st, body }) => {
  if (!["replace", "delete"].includes(body.action)) invalid("action", "Expected `str` in ('replace', 'delete')");
  if (body.action === "replace" && body.replace == null) fail(400, "Say what to replace it with");
  if (!Array.isArray(body.items) || !body.items.length) invalid("items", "Expected 1 to 500 items");
  checkZoneIds(st, body.items.map(i => i.zone_id), "items");
  const mode = body.mode || "exact";
  const jobs = body.items.map(item => {
    const name = st.zones[item.zone_id].name;
    if (body.action === "delete") return deleteJob(st, item.zone_id, name, item.record_id, "Find & delete: ", item.content);
    return updateJob(st, item.zone_id, name, item.record_id, { content: replaced(item.content, body.find, body.replace || "", mode) }, "Find & replace: ", item.content);
  });
  return runJobs(st, jobs);
});

// ---------- templates ----------

// TemplateRecord is encoded with omit_defaults, so a ttl of 1 and empty fields don't appear.
function cleanRecord(r) {
  const out = { type: r.type, name: r.name, content: r.content };
  if (r.ttl != null && r.ttl !== 1) out.ttl = r.ttl;
  if (r.proxied != null) out.proxied = r.proxied;
  if (r.priority != null) out.priority = r.priority;
  if (r.comment != null) out.comment = r.comment;
  return out;
}
const usesSub = (r) => r.name.includes("{sub}") || r.content.includes("{sub}");
const describeTemplate = (t) => ({ id: t.id, name: t.name, description: t.description, records: t.records.map(cleanRecord), uses_sub: t.records.some(usesSub), updated_at: t.updated_at });

function checkTemplate(body) {
  const name = str(body.name).trim();
  if (!name || body.name.length > 100) invalid("name", "Expected `str` of length between 1 and 100");
  if (str(body.description).length > 500) invalid("description", "Expected `str` of length at most 500");
  if (!Array.isArray(body.records) || !body.records.length || body.records.length > 50) invalid("records", "Expected 1 to 50 records");
  for (const r of body.records) {
    checkRecordFields(r);
    if (!/^[A-Za-z0-9_*@.{}-]+$/.test(r.name)) invalid("records", `Expected a name matching '^[A-Za-z0-9_*@.{}-]+$', not ${r.name}`);
  }
  return name;
}

function template(st, id) {
  const t = st.templates.find(x => x.id === +id);
  if (!t) fail(404, "No such template");
  return t;
}

function nameFree(st, name, ownId = null) {
  const other = st.templates.find(t => t.name === name);
  if (other && other.id !== ownId) fail(409, `A template called ${name} already exists`);
}

const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
route("GET", "templates", ({ state: st }) => [...st.templates].sort(byName).map(describeTemplate));
route("POST", "templates", ({ state: st, body }) => {
  const name = checkTemplate(body);
  nameFree(st, name);
  const t = { id: nextId(st), name, description: str(body.description).trim(), records: body.records.map(cleanRecord), updated_at: isoNow() };
  st.templates.push(t);
  log(st, "", "template.save", `Created template ${name} (${plural(body.records.length, "record")})`);
  return describeTemplate(t);
});
route("PUT", "templates/:id", ({ state: st, params, body }) => {
  const t = template(st, params.id);
  const name = checkTemplate(body);
  nameFree(st, name, t.id);
  const old = t.name;
  Object.assign(t, { name, description: str(body.description).trim(), records: body.records.map(cleanRecord), updated_at: isoNow() });
  log(st, "", "template.save", `Edited template ${name}${old !== name ? ` (was ${old})` : ""}`);
  return describeTemplate(t);
});
route("DELETE", "templates/:id", ({ state: st, params }) => {
  const t = template(st, params.id);
  st.templates = st.templates.filter(x => x !== t);
  log(st, "", "template.delete", `Deleted template ${t.name}`);
  return { ok: true };
});
route("GET", "templates/export", ({ state: st }) => {
  const file = { templates: [...st.templates].sort(byName).map(t => ({ name: t.name, records: t.records.map(cleanRecord), description: t.description })), format: "cf-dash.templates", version: 1 };
  return new Raw(JSON.stringify(file, null, 2), "application/json", "dns-templates.json");
});
route("POST", "templates/import", ({ state: st, body }) => {
  if (!Array.isArray(body.templates) || body.templates.length > 200) invalid("templates", "Expected a list of up to 200 templates");
  if ((body.format ?? "cf-dash.templates") !== "cf-dash.templates" || (body.version ?? 1) !== 1) invalid("format", "Expected a cf-dash templates file");
  body.templates.forEach(checkTemplate);
  let created = 0, updated = 0;
  for (const item of body.templates) {
    const name = item.name.trim();
    const t = st.templates.find(x => x.name === name);
    const records = item.records.map(cleanRecord);
    if (!t) { st.templates.push({ id: nextId(st), name, description: str(item.description), records, updated_at: isoNow() }); created++; }
    else { Object.assign(t, { description: str(item.description), records, updated_at: isoNow() }); updated++; }
  }
  log(st, "", "template.import", `Imported templates: ${created} new, ${updated} replaced`);
  return { created, updated };
});

function render(r, zone, sub) {
  const body = { type: r.type, name: qualify(fill(r.name, zone, sub), zone), content: fill(r.content, zone, sub), ttl: r.ttl ?? 1 };
  if (r.proxied != null && PROXIABLE.includes(r.type)) body.proxied = r.proxied;
  if (r.priority != null) body.priority = r.priority;
  if (r.comment) body.comment = fill(r.comment, zone, sub);
  return body;
}

function normContent(type, content) {
  content = content.trim();
  if (type === "TXT" && content.length >= 2 && content[0] === '"' && content.at(-1) === '"') content = content.slice(1, -1);
  return ["CNAME", "MX", "NS", "PTR"].includes(type) ? content.replace(/\.$/, "").toLowerCase() : content;
}

// src/cf_dash/templates.py classify().
function classify(body, existing) {
  const name = body.name.toLowerCase();
  const sameName = existing.filter(r => r.name.toLowerCase() === name);
  for (const r of sameName) if (r.type === body.type && normContent(r.type, r.content) === normContent(body.type, body.content)) return ["exists", [r]];
  const clashes = sameName.filter(r => r.type === body.type || r.type === "CNAME" || body.type === "CNAME");
  return clashes.length ? ["conflict", clashes] : ["new", []];
}

function checkSub(records, sub) {
  if (sub && !/^[A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*$/.test(sub)) invalid("sub", "Not a valid subdomain");
  if (records.some(usesSub) && !sub) fail(400, "This template uses {sub}. Fill in the subdomain.");
}

route("POST", "templates/:id/preview", ({ state: st, params, body }) => {
  const records = template(st, params.id).records;
  const sub = str(body.sub);
  checkSub(records, sub);
  return checkZoneIds(st, body.zone_ids).map(id => {
    const zone = st.zones[id].name;
    const items = records.map((r, index) => {
      const rec = render(r, zone, sub);
      const [status, conflicts] = classify(rec, st.dns[id]);
      return { index, record: rec, status, conflicts: clone(conflicts) };
    });
    return { zone_id: id, zone_name: zone, items, error: null };
  });
}, { write: false });

route("POST", "templates/:id/apply", ({ state: st, params, body }) => {
  const t = template(st, params.id);
  const sub = str(body.sub);
  checkSub(t.records, sub);
  if (!Array.isArray(body.picks) || !body.picks.length) invalid("picks", "Expected 1 to 2000 picks");
  checkZoneIds(st, body.picks.map(p => p.zone_id), "picks");
  const existing = Object.fromEntries([...new Set(body.picks.map(p => p.zone_id))].map(id => [id, clone(st.dns[id])]));
  const seen = new Set();
  const jobs = [];
  for (const { zone_id, index } of body.picks) {
    if (seen.has(`${zone_id}:${index}`)) continue;
    seen.add(`${zone_id}:${index}`);
    if (index >= t.records.length) fail(400, "The template changed. Preview it again.");
    const zone = st.zones[zone_id].name;
    const rec = render(t.records[index], zone, sub);
    const [status] = classify(rec, existing[zone_id]);
    jobs.push(status === "exists"
      ? skippedJob(zone_id, zone, `${rec.type} ${rec.name} → ${rec.content}`, "Already there, skipped")
      : createJob(st, zone_id, zone, rec, `Template ${t.name}: `));
  }
  return runJobs(st, jobs);
});

// ---------- tunnels ----------

function connectors(t) {
  const by = new Map();
  for (const c of t.connections) {
    const key = c.client_id || c.origin_ip;
    const found = by.get(key);
    if (!found) by.set(key, { client_id: key, version: c.client_version, colos: [c.colo_name], opened_at: c.opened_at ?? null, origin_ip: c.origin_ip });
    else if (!found.colos.includes(c.colo_name)) found.colos.push(c.colo_name);
  }
  return [...by.values()];
}

function zoneFor(hostname, zones) {
  let best = null;
  for (const z of zones) if ((hostname === z.name || hostname.endsWith("." + z.name)) && (!best || z.name.length > best.name.length)) best = z;
  return best;
}

route("GET", "tunnels", ({ state: st }) => {
  const zones = zoneList(st).zones;
  const accounts = new Map();
  for (const z of zones) if (!accounts.has(z.account.id)) accounts.set(z.account.id, [z.account.id, z.account.name, z.connection_label]);
  const out = [...accounts.values()].map(([accountId, accountName, label]) => {
    const tunnels = (st.tunnels[accountId] || []).map(t => {
      const rules = t.remote_config ? t.ingress.filter(r => r.hostname).map(r => [r.hostname, r.service, r.path ?? null]) : [];
      const target = `${t.id}.cfargotunnel.com`;
      const routed = new Map();
      for (const z of zones) for (const rec of st.dns[z.id]) {
        if (rec.type === "CNAME" && rec.content.replace(/\.$/, "").toLowerCase() === target) routed.set(rec.name.toLowerCase(), rec);
      }
      const names = [...new Set([...rules.map(([h]) => h), ...routed.keys()])];
      const hostnames = names.map(name => {
        const [, service, path] = rules.find(([h]) => h === name) || [name, "", null];
        const z = zoneFor(name.toLowerCase(), zones);
        let rec = routed.get(name.toLowerCase());
        if (!rec && z) rec = st.dns[z.id].find(r => r.name.toLowerCase() === name.toLowerCase());
        return { hostname: name, service, path, zone_id: z?.id ?? null, zone_name: z?.name ?? null, record_id: rec?.id ?? null, routed: routed.has(name.toLowerCase()) };
      });
      return { id: t.id, name: t.name, status: t.status, created_at: t.created_at ?? null, remotely_managed: t.remote_config, connectors: connectors(t), hostnames };
    });
    return { account_id: accountId, account_name: accountName, connection_label: label, tunnels, missing_permission: null, error: null };
  });
  out.sort((a, b) => compareTuples([a.connection_label, a.account_name], [b.connection_label, b.account_name]));
  return { accounts: out };
}, { write: false });

// ---------- Cloudflare status ----------

const SEVERITY = { operational: 0, under_maintenance: 1, degraded_performance: 2, partial_outage: 3, major_outage: 4 };
const DONE = ["resolved", "postmortem", "completed"];
const worst = (statuses) => statuses.reduce((w, s) => ((SEVERITY[s] || 0) > (SEVERITY[w] || 0) ? s : w), "operational");

function incident(i) {
  return {
    id: "", impact: "none", shortlink: "", created_at: null, updated_at: null, resolved_at: null, scheduled_for: null,
    scheduled_until: null, incident_updates: [], components: [], ...i,
  };
}

function groupComponents(components) {
  const ordered = [...components].sort((a, b) => (a.position || 0) - (b.position || 0));
  const members = new Map(ordered.filter(c => c.group).map(c => [c.id, []]));
  const loose = [];
  for (const c of ordered) {
    if (c.group) continue;
    const out = { name: c.name, status: c.status, description: c.description || null };
    if (members.has(c.group_id)) members.get(c.group_id).push(out);
    else loose.push(out);
  }
  const groups = loose.length ? [{ name: "Services", status: worst(loose.map(c => c.status)), components: loose }] : [];
  for (const c of ordered) if (c.group && members.get(c.id).length) groups.push({ name: c.name, status: worst(members.get(c.id).map(m => m.status)), components: members.get(c.id) });
  return groups;
}

route("GET", "cloudflare-status", () => {
  const { summary: s } = statusPage(now());
  return { indicator: s.status.indicator, description: s.status.description, incidents: s.incidents.filter(i => !DONE.includes(i.status)).map(incident), url: STATUS_PAGE };
}, { write: false });
route("GET", "cloudflare-status/details", () => {
  const { summary: s, history } = statusPage(now());
  return {
    indicator: s.status.indicator, description: s.status.description, updated_at: s.page.updated_at ?? null,
    incidents: s.incidents.filter(i => !DONE.includes(i.status)).map(incident),
    maintenances: s.scheduled_maintenances.filter(m => !DONE.includes(m.status)).map(incident),
    groups: groupComponents(s.components),
    history: history.filter(i => DONE.includes(i.status)).slice(0, 25).map(incident),
    history_available: true, url: STATUS_PAGE,
  };
}, { write: false });
