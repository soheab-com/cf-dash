// Domains: a phone-first Cloudflare DNS and settings manager.
const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
const tabsEl = $("#tabs");

const ICONS = {
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.5 4.3 4.3 0 0 0 7 18z"/></svg>',
  overview: '<svg viewBox="0 0 24 24"><path d="M4 19V10M10 19V5M16 19v-7M22 19H2"/></svg>',
  dns: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};
const LOGO = '<svg viewBox="0 0 512 512"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbad41"/><stop offset="1" stop-color="#f6821f"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#lg)"/><path fill="#fff" d="M150 330h222a52 52 0 0 0 6-103.6A84 84 0 0 0 220 198a62 62 0 0 0-92 58 38 38 0 0 0 22 74z"/></svg>';

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- api ----------

class ApiError extends Error {
  constructor(status, body) {
    super(body?.detail || `Request failed (${status})`);
    this.status = status;
    this.code = body?.code;
  }
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`api/${path}`, {
    method,
    headers: { Accept: "application/json", ...(method !== "GET" && { "X-CF-Dash": "1", "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) {
    const err = new ApiError(res.status, data);
    if (err.code === "not_connected") { state.connection = null; go("#/"); }
    throw err;
  }
  return data;
}

// ---------- state + routing ----------

const state = {
  connection: undefined,
  zones: null,
  zone: {},       // id -> zone
  dns: {},        // id -> records
  settings: {},   // id -> settings
  dnsFilter: { q: "", type: "All" },
  days: 7,
};

const go = (hash) => { if (location.hash !== hash) location.hash = hash; else render(); };
addEventListener("hashchange", () => render());

function setHeader(title, subtitle = "", back = false) {
  $("#title").textContent = title;
  $("#subtitle").textContent = subtitle;
  $("#back").hidden = !back;
  document.title = title === "Domains" ? "Domains" : `${title} · Domains`;
}

$("#back").onclick = () => go("#/");
$("#refresh").onclick = async () => {
  const btn = $("#refresh");
  btn.classList.add("spin");
  state.zones = null; state.dns = {}; state.settings = {}; state.zone = {};
  await render().catch(() => {});
  btn.classList.remove("spin");
};
addEventListener("scroll", () => $(".top").classList.toggle("scrolled", scrollY > 4), { passive: true });

async function render() {
  closeSheet();
  const [, page, zoneId, tab] = location.hash.match(/^#\/(zone)?\/?([0-9a-f]{32})?\/?(\w+)?/) || [];
  try {
    if (state.connection === undefined) state.connection = await api("connection");
    if (!state.connection.connected) return renderConnect();
    if (page === "zone" && zoneId) return await renderZone(zoneId, tab || "overview");
    return await renderZones();
  } catch (e) {
    if (e.code === "not_connected") return renderConnect();
    view.innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
  }
}

// ---------- connect ----------

function renderConnect() {
  setHeader("Domains");
  tabsEl.hidden = true;
  $("#refresh").hidden = true;
  const c = state.connection || {};
  const err = new URLSearchParams(location.search).get("error");
  view.innerHTML = `
    <div class="hero">
      <div class="logo">${LOGO}</div>
      <h2>Connect Cloudflare</h2>
      <p>Your DNS records and domain settings, in a layout that works on your phone.</p>
    </div>
    ${err ? `<p class="hint" style="color:var(--bad);text-align:center">Cloudflare sign-in didn't finish (${esc(err)}). Try again.</p>` : ""}
    ${c.oauth_available ? `
      <div style="padding:16px 0 0"><a class="btn primary block" href="oauth/start">Sign in with Cloudflare</a></div>
      <div class="or">or use an API token</div>` : `<div class="section-title">Use an API token</div>`}
    <div class="card steps">
      <div class="step"><div>
        <p><b>Create a token</b><br><span class="hint" style="margin:0">The link opens Cloudflare with the right permissions already ticked: zone read, DNS edit, zone settings edit, cache purge and analytics read.</span></p>
        <a class="btn" href="${esc(c.token_url)}" target="_blank" rel="noopener">${ICONS.ext} Create token on Cloudflare</a>
      </div></div>
      <div class="step"><div>
        <p><b>Paste it here</b></p>
        <form id="token-form" class="field" autocomplete="off">
          <input name="token" type="password" placeholder="Your API token" required minlength="20" autocapitalize="off" spellcheck="false">
          <button class="btn primary" type="submit">Connect</button>
        </form>
        <p class="hint" style="margin:0">It's checked with Cloudflare, then stored encrypted on the server. It never comes back to the browser.</p>
      </div></div>
    </div>`;
  $("#token-form").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true; btn.textContent = "Checking…";
    try {
      await api("connection/token", { method: "POST", body: { token: e.target.token.value } });
      state.connection = undefined;
      history.replaceState(null, "", location.pathname + "#/");
      toast("Connected");
      render();
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false; btn.textContent = "Connect";
    }
  };
}

// ---------- zones ----------

async function loadZones() {
  if (!state.zones) state.zones = await api("zones");
  for (const z of state.zones) state.zone[z.id] = z;
  return state.zones;
}

async function renderZones() {
  setHeader("Domains", state.connection.label);
  tabsEl.hidden = true;
  $("#refresh").hidden = false;
  if (!state.zones) view.innerHTML = '<div class="card">' + '<div class="skeleton"></div>'.repeat(3) + "</div>";
  const zones = await loadZones();
  view.innerHTML = `
    <label class="search">${ICONS.search}<input id="zq" type="search" placeholder="Search domains" autocomplete="off"></label>
    <ul class="card list" id="zl"></ul>
    <div class="actions" style="padding:16px 0">
      <button class="btn block" id="settings-btn">${ICONS.gear} Connection</button>
    </div>`;
  const draw = () => {
    const q = $("#zq").value.trim().toLowerCase();
    const list = zones.filter((z) => z.name.includes(q));
    $("#zl").innerHTML = list.length ? list.map((z) => `
      <li><button class="zone" data-id="${z.id}">
        <span class="fav">${esc(z.name[0].toUpperCase())}</span>
        <span class="meta">
          <span class="name">${esc(z.name)}</span>
          <span class="sub">${esc(z.plan.name)} · ${esc(z.account.name)}</span>
        </span>
        ${statusBadge(z)}${ICONS.chev}
      </button></li>`).join("") : `<li class="empty">${zones.length ? "No matches" : "No domains on this account, or the token can't see them."}</li>`;
  };
  $("#zq").oninput = draw;
  $("#zl").onclick = (e) => { const b = e.target.closest(".zone"); if (b) go(`#/zone/${b.dataset.id}/overview`); };
  $("#settings-btn").onclick = connectionSheet;
  draw();
}

function statusBadge(z) {
  if (z.paused) return '<span class="badge warn">Paused</span>';
  if (z.status === "active") return '<span class="badge good">Active</span>';
  return `<span class="badge warn">${esc(z.status[0].toUpperCase() + z.status.slice(1))}</span>`;
}

function connectionSheet() {
  const c = state.connection;
  openSheet(`
    <h2>Connection</h2>
    <dl class="kv">
      <dt>Method</dt><dd>${c.kind === "oauth" ? "Cloudflare sign-in" : "API token"}</dd>
      <dt>Details</dt><dd>${esc(c.label)}</dd>
      <dt>Since</dt><dd>${new Date(c.connected_at).toLocaleString()}</dd>
    </dl>
    <div class="actions">
      <button class="btn danger" id="disc">Disconnect</button>
    </div>`);
  $("#disc").onclick = async () => {
    if (!confirm("Disconnect? The stored credentials are deleted from the server.")) return;
    await api("connection", { method: "DELETE" });
    Object.assign(state, { connection: undefined, zones: null, dns: {}, settings: {}, zone: {} });
    render();
  };
}

// ---------- zone ----------

const TABS = [
  ["overview", "Overview", ICONS.overview],
  ["dns", "DNS", ICONS.dns],
  ["ssl", "SSL/TLS", ICONS.lock],
  ["caching", "Caching", ICONS.bolt],
  ["security", "Security", ICONS.shield],
];

async function renderZone(id, tab) {
  if (!state.zone[id]) state.zone[id] = await api(`zones/${id}`);
  const z = state.zone[id];
  setHeader(z.name, `${z.plan.name}`, true);
  $("#refresh").hidden = false;
  tabsEl.hidden = false;
  tabsEl.innerHTML = TABS.map(([k, label, icon]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${icon}${label}</button>`).join("");
  tabsEl.onclick = (e) => { const b = e.target.closest("button"); if (b) go(`#/zone/${id}/${b.dataset.tab}`); };
  view.innerHTML = '<div class="card">' + '<div class="skeleton"></div>'.repeat(4) + "</div>";
  const fn = { overview: zoneOverview, dns: zoneDns, ssl: zoneSsl, caching: zoneCaching, security: zoneSecurity }[tab] || zoneOverview;
  await fn(z);
}

// overview

const fmtNum = (n) => Intl.NumberFormat(undefined, { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
const fmtBytes = (b) => {
  const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`;
};

async function zoneOverview(z) {
  const [rows, activity] = await Promise.all([
    api(`zones/${z.id}/analytics?days=${state.days}`).catch((e) => ({ error: e.message })),
    api(`activity?zone=${encodeURIComponent(z.name)}&limit=10`),
  ]);
  let analytics;
  if (rows.error) {
    analytics = `<div class="card"><p class="empty" style="padding:20px">Analytics aren't available: ${esc(rows.error)}</p></div>`;
  } else {
    const sum = (k) => rows.reduce((a, r) => a + r.sum[k], 0);
    const req = sum("requests"), cached = sum("cachedRequests");
    const max = Math.max(1, ...rows.map((r) => r.sum.requests));
    const w = 100 / Math.max(rows.length, 1);
    const bars = rows.map((r, i) => {
      const h = (r.sum.requests / max) * 100, hc = (r.sum.cachedRequests / max) * 100;
      return `<rect x="${i * w + w * .15}" y="${100 - h}" width="${w * .7}" height="${h}" rx="1.2" fill="var(--orange-2)" opacity=".45"><title>${r.dimensions.date}: ${fmtNum(r.sum.requests)} requests</title></rect>
              <rect x="${i * w + w * .15}" y="${100 - hc}" width="${w * .7}" height="${hc}" rx="1.2" fill="var(--orange)"/>`;
    }).join("");
    analytics = `
      <div class="stats">
        <div class="card stat"><small>Requests</small><strong>${fmtNum(req)}</strong></div>
        <div class="card stat"><small>Served from cache</small><strong>${req ? Math.round((cached / req) * 100) : 0}%</strong></div>
        <div class="card stat"><small>Bandwidth</small><strong>${fmtBytes(sum("bytes"))}</strong></div>
        <div class="card stat"><small>Threats blocked</small><strong>${fmtNum(sum("threats"))}</strong></div>
      </div>
      <div class="card chart">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">${bars}</svg>
        <div class="legend"><span>${esc(rows[0]?.dimensions.date ?? "")}</span><span><span style="color:var(--orange)">■</span> cached <span style="color:var(--orange-2)">■</span> total</span><span>${esc(rows.at(-1)?.dimensions.date ?? "")}</span></div>
      </div>`;
  }
  view.innerHTML = `
    <div class="range chips">${[1, 7, 30].map((d) => `<button class="chip" data-d="${d}" aria-pressed="${d === state.days}">${d === 1 ? "24 hours" : `${d} days`}</button>`).join("")}</div>
    ${analytics}
    <div class="section-title">Domain</div>
    <div class="card"><dl class="kv">
      <dt>Status</dt><dd>${statusBadge(z)}</dd>
      <dt>Nameservers</dt><dd>${z.name_servers.map(esc).join("<br>")}</dd>
      <dt>Account</dt><dd>${esc(z.account.name)}</dd>
      ${z.activated_on ? `<dt>Active since</dt><dd>${new Date(z.activated_on).toLocaleDateString()}</dd>` : ""}
    </dl></div>
    <div class="section-title">Recent changes from this app</div>
    <ul class="card list activity">${activity.length ? activity.map((a) => `
      <li><div class="what">${esc(a.detail)}</div><div class="when">${esc(actionLabel(a.action))} · ${timeAgo(a.at)}</div></li>`).join("")
      : '<li class="empty" style="padding:20px">Nothing changed here yet.</li>'}</ul>
    <div class="actions" style="padding:16px 0">
      <a class="btn block" href="https://dash.cloudflare.com/${z.account.id}/${z.name}" target="_blank" rel="noopener">${ICONS.ext} Open in Cloudflare</a>
    </div>`;
  view.querySelector(".range").onclick = (e) => {
    const b = e.target.closest("[data-d]"); if (!b) return;
    state.days = +b.dataset.d; zoneOverview(z);
  };
}

const actionLabel = (a) => ({ "dns.create": "Added record", "dns.update": "Edited record", "dns.delete": "Deleted record", setting: "Setting", purge: "Cache purged" })[a] || a;

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, sec] of [["day", 86400], ["hour", 3600], ["minute", 60]]) if (s >= sec) return rtf.format(-Math.floor(s / sec), unit);
  return "just now";
}

// dns

const RECORD_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SRV", "CAA", "PTR", "HTTPS", "SVCB", "TLSA", "DS", "NAPTR", "CERT", "DNSKEY", "LOC", "SMIMEA", "SSHFP", "URI"];
const PROXIABLE = new Set(["A", "AAAA", "CNAME"]);
const TTLS = [[1, "Auto"], [60, "1 min"], [120, "2 min"], [300, "5 min"], [600, "10 min"], [900, "15 min"], [1800, "30 min"], [3600, "1 hour"], [7200, "2 hours"], [18000, "5 hours"], [43200, "12 hours"], [86400, "1 day"]];

const shortName = (name, zone) => name === zone ? "@" : name.endsWith("." + zone) ? name.slice(0, -zone.length - 1) : name;

async function zoneDns(z) {
  if (!state.dns[z.id]) state.dns[z.id] = await api(`zones/${z.id}/dns`);
  const records = state.dns[z.id];
  const types = ["All", ...new Set(records.map((r) => r.type).sort())];
  if (!types.includes(state.dnsFilter.type)) state.dnsFilter.type = "All";
  view.innerHTML = `
    <label class="search">${ICONS.search}<input id="dq" type="search" placeholder="Search ${records.length} records" value="${esc(state.dnsFilter.q)}" autocomplete="off"></label>
    <div class="chips" id="dt">${types.map((t) => `<button class="chip" data-t="${t}" aria-pressed="${t === state.dnsFilter.type}">${t}</button>`).join("")}</div>
    <ul class="card list" id="dl"></ul>
    <div class="actions" style="padding:16px 0">
      <a class="btn block" href="api/zones/${z.id}/export" download>${ICONS.download} Export zone file</a>
    </div>
    <button class="fab" id="add" aria-label="Add record">${ICONS.plus}</button>`;
  const draw = () => {
    const q = state.dnsFilter.q.toLowerCase();
    const list = records
      .filter((r) => state.dnsFilter.type === "All" || r.type === state.dnsFilter.type)
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.content.toLowerCase().includes(q) || (r.comment || "").toLowerCase().includes(q))
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    $("#dl").innerHTML = list.length ? list.map((r) => `
      <li><div class="rec" data-id="${r.id}" role="button" tabindex="0">
        <span class="type">${esc(r.type)}</span>
        <span class="meta">
          <span class="name">${esc(shortName(r.name, z.name))}</span>
          <span class="content">${r.priority != null && r.type === "MX" ? `${r.priority} ` : ""}${esc(r.content)}</span>
        </span>
        <button class="cloud ${r.proxied ? "on" : ""}" data-proxy="${r.id}" ${r.proxiable ? "" : "disabled"} aria-label="${r.proxied ? "Proxied" : "DNS only"}" title="${r.proxied ? "Proxied through Cloudflare" : "DNS only"}">${ICONS.cloud}</button>
      </div></li>`).join("") : `<li class="empty">${records.length ? "No records match" : "No DNS records yet"}</li>`;
  };
  $("#dq").oninput = (e) => { state.dnsFilter.q = e.target.value; draw(); };
  $("#dt").onclick = (e) => {
    const b = e.target.closest("[data-t]"); if (!b) return;
    state.dnsFilter.type = b.dataset.t;
    $("#dt").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b));
    draw();
  };
  $("#dl").onclick = async (e) => {
    const proxy = e.target.closest("[data-proxy]");
    if (proxy) {
      e.stopPropagation();
      const r = records.find((x) => x.id === proxy.dataset.proxy);
      proxy.disabled = true;
      try {
        const upd = await api(`zones/${z.id}/dns/${r.id}`, { method: "PATCH", body: { proxied: !r.proxied } });
        Object.assign(r, upd);
        toast(upd.proxied ? "Proxied through Cloudflare" : "DNS only");
      } catch (err) { toast(err.message, true); }
      draw();
      return;
    }
    const row = e.target.closest(".rec");
    if (row) recordSheet(z, records.find((x) => x.id === row.dataset.id), draw);
  };
  $("#dl").onkeydown = (e) => { if (e.key === "Enter" && e.target.classList.contains("rec")) e.target.click(); };
  $("#add").onclick = () => recordSheet(z, null, draw);
  draw();
}

function recordSheet(z, rec, redraw) {
  const r = rec || { type: "A", name: "", content: "", ttl: 1, proxied: true, priority: 10, comment: "" };
  openSheet(`
    <h2>${rec ? "Edit record" : "Add record"}</h2>
    <form class="form" id="rf" autocomplete="off">
      <div class="two">
        <label class="field"><span>Type</span><select name="type">${RECORD_TYPES.map((t) => `<option ${t === r.type ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="field"><span>TTL</span><select name="ttl">${TTLS.map(([v, l]) => `<option value="${v}" ${v === r.ttl ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      </div>
      <label class="field"><span>Name</span>
        <input name="name" value="${esc(rec ? shortName(r.name, z.name) : "")}" placeholder="@ for ${esc(z.name)}" required autocapitalize="off" spellcheck="false">
        <span class="help" id="fqdn"></span>
      </label>
      <label class="field" id="content-field"><span id="content-label">Content</span>
        <textarea name="content" rows="2" required autocapitalize="off" spellcheck="false">${esc(r.content)}</textarea>
      </label>
      <label class="field" id="prio-field"><span>Priority</span><input name="priority" type="number" min="0" max="65535" value="${r.priority ?? 10}"></label>
      <label class="inline-switch" id="proxy-field">
        <span><b>Proxy through Cloudflare</b><small>Hides your server's IP and turns on caching and protection</small></span>
        <span class="switch"><input type="checkbox" name="proxied" ${r.proxied ? "checked" : ""}><span></span></span>
      </label>
      <label class="field"><span>Note</span><input name="comment" value="${esc(r.comment || "")}" placeholder="Optional, only you see this" maxlength="500"></label>
    </form>
    <div class="actions">
      ${rec ? '<button class="btn danger" id="del">Delete</button>' : ""}
      <button class="btn primary" id="save">${rec ? "Save" : "Add record"}</button>
    </div>`);
  const f = $("#rf");
  const sync = () => {
    const t = f.type.value;
    const proxiable = PROXIABLE.has(t);
    $("#proxy-field").hidden = !proxiable;
    $("#prio-field").hidden = !["MX", "URI"].includes(t);
    $("#content-label").textContent = { A: "IPv4 address", AAAA: "IPv6 address", CNAME: "Target", MX: "Mail server", NS: "Nameserver", TXT: "Text" }[t] || "Content";
    const n = f.name.value.trim();
    $("#fqdn").textContent = n ? (n === "@" ? z.name : n.endsWith(z.name) ? n : `${n}.${z.name}`) : "";
    if (!proxiable) f.proxied.checked = false;
  };
  f.oninput = sync; sync();
  $("#save").onclick = async () => {
    if (!f.reportValidity()) return;
    const t = f.type.value;
    const n = f.name.value.trim();
    const body = {
      type: t,
      name: n === "@" ? z.name : n,
      content: f.content.value.trim(),
      ttl: +f.ttl.value,
      ...(PROXIABLE.has(t) && { proxied: f.proxied.checked }),
      ...(["MX", "URI"].includes(t) && { priority: +f.priority.value }),
      comment: f.comment.value.trim() || null,
    };
    if (body.comment === null) delete body.comment;
    $("#save").disabled = true;
    try {
      const list = state.dns[z.id];
      if (rec) Object.assign(rec, await api(`zones/${z.id}/dns/${rec.id}`, { method: "PATCH", body }));
      else list.push(await api(`zones/${z.id}/dns`, { method: "POST", body }));
      closeSheet(); toast(rec ? "Saved" : "Record added"); redraw();
    } catch (err) { toast(err.message, true); $("#save").disabled = false; }
  };
  if (rec) $("#del").onclick = async () => {
    if (!confirm(`Delete ${rec.type} ${rec.name}?`)) return;
    try {
      await api(`zones/${z.id}/dns/${rec.id}`, { method: "DELETE" });
      state.dns[z.id] = state.dns[z.id].filter((x) => x.id !== rec.id);
      closeSheet(); toast("Deleted"); zoneDns(z);
    } catch (err) { toast(err.message, true); }
  };
}

// settings tabs

async function loadSettings(z) {
  if (!state.settings[z.id]) state.settings[z.id] = await api(`zones/${z.id}/settings`);
  return state.settings[z.id];
}

async function saveSetting(z, key, value, el) {
  const s = state.settings[z.id];
  const old = s[key]?.value;
  if (el) el.disabled = true;
  try {
    const res = await api(`zones/${z.id}/settings/${key}`, { method: "PATCH", body: { value } });
    s[key] = res;
    toast("Saved");
    return true;
  } catch (err) {
    toast(err.message, true);
    if (s[key]) s[key].value = old;
    return false;
  } finally { if (el) el.disabled = false; }
}

function toggleRow(z, s, key, title, desc, on = "on", off = "off") {
  if (!s[key]) return "";
  return `<li class="row"><span class="label"><b>${title}</b><span>${desc}</span></span>
    <span class="switch"><input type="checkbox" data-toggle="${key}" data-on="${on}" data-off="${off}" ${s[key].value === on ? "checked" : ""} ${s[key].editable ? "" : "disabled"} aria-label="${title}"><span></span></span></li>`;
}

function selectRow(s, key, title, desc, options) {
  if (!s[key]) return "";
  return `<li class="row"><span class="label"><b>${title}</b><span>${desc}</span></span>
    <select data-select="${key}" ${s[key].editable ? "" : "disabled"} aria-label="${title}">${options.map(([v, l]) => `<option value="${v}" ${String(s[key].value) === String(v) ? "selected" : ""}>${l}</option>`).join("")}</select></li>`;
}

function bindSettings(z) {
  view.onchange = async (e) => {
    const t = e.target;
    if (t.dataset.toggle) {
      const ok = await saveSetting(z, t.dataset.toggle, t.checked ? t.dataset.on : t.dataset.off, t);
      if (!ok) t.checked = !t.checked;
    } else if (t.dataset.select) {
      const raw = t.value;
      const ok = await saveSetting(z, t.dataset.select, /^\d+$/.test(raw) ? +raw : raw, t);
      if (!ok) t.value = state.settings[z.id][t.dataset.select].value;
    }
  };
}

const SSL_MODES = [
  ["off", "Off", "No HTTPS at all"],
  ["flexible", "Flexible", "HTTPS to visitors, HTTP to your server"],
  ["full", "Full", "HTTPS both ways, any certificate"],
  ["strict", "Full (strict)", "HTTPS both ways, valid certificate"],
];

async function zoneSsl(z) {
  const s = await loadSettings(z);
  view.innerHTML = `
    <div class="section-title">Encryption mode</div>
    <div class="card"><div class="seg" id="ssl">${SSL_MODES.map(([v, l, d]) => `<button data-v="${v}" aria-pressed="${s.ssl?.value === v}"><b>${l}</b><span>${d}</span></button>`).join("")}</div></div>
    <p class="hint">Full (strict) is the safest choice when your server has a valid certificate.</p>
    <div class="section-title">HTTPS</div>
    <ul class="card list">
      ${toggleRow(z, s, "always_use_https", "Always use HTTPS", "Redirect every HTTP request to HTTPS")}
      ${toggleRow(z, s, "automatic_https_rewrites", "Automatic HTTPS rewrites", "Fix http:// links on your pages")}
      ${toggleRow(z, s, "tls_1_3", "TLS 1.3", "Faster, more secure handshakes", "on", "off")}
      ${selectRow(s, "min_tls_version", "Minimum TLS version", "Older clients below this can't connect", [["1.0", "TLS 1.0"], ["1.1", "TLS 1.1"], ["1.2", "TLS 1.2"], ["1.3", "TLS 1.3"]])}
    </ul>`;
  $("#ssl").onclick = async (e) => {
    const b = e.target.closest("[data-v]"); if (!b || b.getAttribute("aria-pressed") === "true") return;
    if (b.dataset.v === "off" && !confirm("Turn HTTPS off for this domain?")) return;
    if (await saveSetting(z, "ssl", b.dataset.v)) $("#ssl").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
  };
  bindSettings(z);
}

async function zoneCaching(z) {
  const s = await loadSettings(z);
  const dev = s.development_mode;
  view.innerHTML = `
    <div class="section-title">Purge cache</div>
    <div class="card">
      <form class="form" id="pf" style="padding:16px">
        <label class="field"><span>URLs to purge</span>
          <textarea name="files" rows="3" placeholder="https://${esc(z.name)}/style.css&#10;One per line, up to 30"></textarea>
        </label>
      </form>
      <div class="actions" style="padding-top:0">
        <button class="btn" id="purge-urls">Purge URLs</button>
        <button class="btn primary" id="purge-all">Purge everything</button>
      </div>
    </div>
    <div class="section-title">Settings</div>
    <ul class="card list">
      ${toggleRow(z, s, "development_mode", "Development mode", dev?.value === "on" && dev.time_remaining ? `Bypasses the cache · ${Math.ceil(dev.time_remaining / 60)} min left` : "Bypass the cache for 3 hours while you work")}
      ${selectRow(s, "cache_level", "Caching level", "How query strings affect caching", [["basic", "No query string"], ["simplified", "Ignore query string"], ["aggressive", "Standard"]])}
      ${selectRow(s, "browser_cache_ttl", "Browser cache TTL", "How long browsers keep files", [[0, "Respect headers"], [1800, "30 minutes"], [3600, "1 hour"], [14400, "4 hours"], [28800, "8 hours"], [86400, "1 day"], [604800, "1 week"], [2678400, "1 month"], [31536000, "1 year"]])}
      ${toggleRow(z, s, "always_online", "Always Online", "Show a cached copy when your server is down")}
    </ul>
    <div class="section-title">Speed</div>
    <ul class="card list">
      ${toggleRow(z, s, "brotli", "Brotli", "Smaller files for browsers that support it")}
      ${toggleRow(z, s, "early_hints", "Early Hints", "Let browsers start loading assets sooner")}
      ${toggleRow(z, s, "http3", "HTTP/3", "QUIC for faster connections")}
      ${toggleRow(z, s, "0rtt", "0-RTT", "Faster repeat connections over TLS 1.3")}
      ${toggleRow(z, s, "ipv6", "IPv6", "Answer visitors over IPv6")}
    </ul>`;
  const purge = async (body, btn) => {
    btn.disabled = true;
    try { await api(`zones/${z.id}/purge`, { method: "POST", body }); toast("Cache purged"); }
    catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };
  $("#purge-all").onclick = (e) => confirm(`Purge everything cached for ${z.name}?`) && purge({ everything: true }, e.target);
  $("#purge-urls").onclick = (e) => {
    const files = $("#pf").files.value.split(/\s+/).map((x) => x.trim()).filter(Boolean);
    if (!files.length) return toast("Add at least one URL", true);
    purge({ files: files.slice(0, 30) }, e.target).then(() => { $("#pf").files.value = ""; });
  };
  bindSettings(z);
}

async function zoneSecurity(z) {
  const s = await loadSettings(z);
  const ua = s.security_level?.value === "under_attack";
  view.innerHTML = `
    <div class="card" style="${ua ? "border-color:var(--orange);background:var(--orange-soft)" : ""}">
      <div class="row">
        <span class="label"><b>Under Attack mode</b><span>${ua ? "On. Visitors see a short check before the site loads." : "Use it when the site is being flooded. Visitors get a short browser check."}</span></span>
        <span class="switch"><input type="checkbox" id="uam" ${ua ? "checked" : ""} aria-label="Under Attack mode"><span></span></span>
      </div>
    </div>
    <div class="section-title">Settings</div>
    <ul class="card list">
      ${selectRow(s, "security_level", "Security level", "How easily visitors get challenged", [["essentially_off", "Essentially off"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["under_attack", "Under attack"]])}
    </ul>`;
  $("#uam").onchange = async (e) => {
    const on = e.target.checked;
    if (await saveSetting(z, "security_level", on ? "under_attack" : "medium", e.target)) zoneSecurity(z);
    else e.target.checked = !on;
  };
  bindSettings(z);
}

// ---------- sheet + toast ----------

const sheet = $("#sheet"), backdrop = $("#backdrop");

function openSheet(html) {
  sheet.innerHTML = `<div class="grab"></div>${html}`;
  sheet.hidden = backdrop.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => { sheet.classList.add("open"); backdrop.classList.add("open"); }));
}

function closeSheet() {
  if (sheet.hidden) return;
  sheet.classList.remove("open"); backdrop.classList.remove("open");
  sheet.style.transform = "";
  setTimeout(() => { if (!sheet.classList.contains("open")) sheet.hidden = backdrop.hidden = true; }, 350);
}
backdrop.onclick = closeSheet;
addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });

// Drag the sheet down to close it; dragging up past the top resists like a rubber band.
let drag = null;
sheet.addEventListener("touchstart", (e) => {
  if (sheet.scrollTop > 0 || e.target.closest("input, textarea, select")) return;
  drag = { y: e.touches[0].clientY, dy: 0 };
  sheet.style.transition = "none";
}, { passive: true });
sheet.addEventListener("touchmove", (e) => {
  if (!drag) return;
  const dy = e.touches[0].clientY - drag.y;
  drag.dy = dy;
  const shown = dy > 0 ? dy : -Math.pow(-dy, 0.7);
  sheet.style.transform = `translateY(${shown}px)`;
}, { passive: true });
sheet.addEventListener("touchend", () => {
  if (!drag) return;
  sheet.style.transition = "";
  sheet.style.transform = "";
  if (drag.dy > 110) closeSheet();
  drag = null;
});

let toastTimer;
function toast(msg, error = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("error", error);
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove("show"); setTimeout(() => (t.hidden = true), 300); }, error ? 4500 : 2200);
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {});
render();
