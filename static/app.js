import { createSpring, rubberBanded, velocityOf } from "./motion.js";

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
  redirect: '<svg viewBox="0 0 24 24"><path d="M4 7h11a5 5 0 0 1 0 10H9M4 7l4-4M4 7l4 4"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 20V9M7 14l5-5 5 5M5 4h14"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  log: '<svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v7"/></svg>',
  tunnel: '<svg viewBox="0 0 24 24"><path d="M3 20V11a9 9 0 0 1 18 0v9M7 20v-8a5 5 0 0 1 10 0v8M3 20h18"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1" stroke-width="2.4"/></svg>',
  plug: '<svg viewBox="0 0 24 24"><path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0V7ZM12 17v5"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};
// Icons are decorative; buttons carry their own text or aria-label.
for (const key of Object.keys(ICONS)) ICONS[key] = ICONS[key].replace("<svg ", '<svg aria-hidden="true" focusable="false" ');

const LOGO = '<svg viewBox="0 0 512 512"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbad41"/><stop offset="1" stop-color="#f6821f"/></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#lg)"/><path fill="#fff" d="M150 330h222a52 52 0 0 0 6-103.6A84 84 0 0 0 220 198a62 62 0 0 0-92 58 38 38 0 0 0 22 74z"/></svg>';

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---------- api ----------

class ApiError extends Error {
  constructor(status, body) {
    super(body?.detail || `Request failed (${status})`);
    this.status = status;
    this.code = body?.code;
    this.permission = body?.permission;
  }
}

async function api(path, { method = "GET", body, signal = method === "GET" ? pageRequest?.signal : undefined } = {}) {
  if (method === "GET" && signal && AbortSignal.any && AbortSignal.timeout) {
    signal = AbortSignal.any([signal, AbortSignal.timeout(25000)]);
  }
  const res = await fetch(`api/${path}`, {
    method, signal,
    headers: { Accept: "application/json", ...(method !== "GET" && { "X-CF-Dash": "1", "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  signal?.throwIfAborted();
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
  zoneErrors: [],
  zoneConn: "all",
  zone: {},       // id -> zone
  dns: {},        // id -> records
  redirects: {},  // id -> redirect rules
  settings: {},   // id -> settings
  dnsFilter: {},
  days: 7,
};

// Remember where the user was (filters, sub-tabs, open sheet or settings, scroll) across reloads of this tab.
const UI_KEY = "cf-dash.ui";
let openedSheet = null; // { kind, zone } for sheets that can be reopened after a reload
const savedUi = (() => {
  try { return JSON.parse(sessionStorage.getItem(UI_KEY)) || {}; } catch { return {}; }
})();
for (const key of ["zoneConn", "securityTab", "days"]) if (savedUi[key] != null) state[key] = savedUi[key];
if (savedUi.dnsFilter?.zone) state.dnsFilter = savedUi.dnsFilter;
addEventListener("pagehide", () => {
  const looks = document.querySelector("#looks");
  const ui = {
    hash: location.hash,
    zoneConn: state.zoneConn, securityTab: state.securityTab, days: state.days, dnsFilter: state.dnsFilter,
    scroll: scrollY,
    sheet: openedSheet,
    settings: looks?.open ? looks.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("aria-controls") || "design" : null,
  };
  try { sessionStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* Storage may be disabled. */ }
});

async function restoreUi() {
  if (savedUi.hash !== location.hash) return;
  if (savedUi.scroll) scrollTo(0, savedUi.scroll);
  const z = savedUi.sheet && (state.zone[savedUi.sheet.zone] || state.zones?.find((x) => x.id === savedUi.sheet.zone));
  if (z && savedUi.sheet.kind === "quick") quickActions(z, () => render());
  else if (z && savedUi.sheet.kind === "info") domainInfo(z, await loadSettings(z).catch(() => ({})));
  else if (savedUi.settings) openSettings(savedUi.settings);
}

const go = (hash) => { if (location.hash !== hash) location.hash = hash; else render(); };
addEventListener("hashchange", () => render());

function setHeader(title, subtitle = "", back = false) {
  $("#title").textContent = title;
  $("#subtitle").textContent = subtitle;
  $("#back").hidden = !back;
  document.title = title === "Domains" ? "Domains" : `${title} · Domains`;
}

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
function setBusy(control, busy) {
  control.disabled = busy;
  if (busy) control.setAttribute("aria-busy", "true");
  else control.removeAttribute("aria-busy");
}

let pageRequest;
let renderedRoute = "";
let placeholderTimer;

function loadingRows(count = 3) {
  return `<div class="card loading-list">${'<div class="loading-row"><i></i><span></span></div>'.repeat(count)}</div>`;
}

function loadingPage(tab) {
  const block = cls => `<div class="skeleton ${cls}"></div>`;
  if (tab === "overview") {
    return block("loading-strip") + `<div class="metrics">${block("loading-tile").repeat(4)}</div>` + block("loading-chart");
  }
  if (tab === "dns" || tab === "domains") {
    return block("loading-search") + (tab === "dns" ? block("loading-strip") : "") + loadingRows(5);
  }
  return block("loading-heading") + loadingRows(tab === "ssl" ? 3 : 2) + block("loading-heading") + loadingRows();
}

// Animate only newly inserted surfaces, never the main element containing fixed controls.
function reveal(container, refresh = false) {
  if (reducedMotion.matches || !container.isConnected) return;
  const elements = [...container.children].filter(el => !el.matches(".fab, [hidden]")).slice(0, 7);
  elements.forEach((el, i) => {
    el.animate([
      { opacity: refresh ? .7 : .2, translate: refresh ? "none" : "0 6px" },
      { opacity: 1, translate: "0 0" },
    ], { duration: refresh ? 140 : 220, delay: refresh ? 0 : Math.min(i, 4) * 22, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
  });
}

$("#back").onclick = () => go("#/");
$("#refresh").onclick = () => render(true);
function updateHeader() {
  $(".top").classList.toggle("scrolled", document.documentElement.dataset.theme !== "glass" && scrollY > 4);
}
addEventListener("scroll", updateHeader, { passive: true });
document.addEventListener("designchange", updateHeader);

async function render(refresh = false) {
  closeSheet();
  const route = location.hash;
  const [, page, zoneId, tab, recordId] = route.match(/^#\/(zone)?\/?([0-9a-f]{32})?\/?(\w+)?\/?([0-9a-f]{32})?/) || [];
  state.openRecord = tab === "dns" ? recordId : null;
  const section = zoneId ? tab || "overview" : "domains";
  const label = TABS.find(([key]) => key === section)?.[1] || "domains";
  const keep = refresh && route === renderedRoute && view.hasChildNodes();
  const refreshButton = $("#refresh");
  pageRequest?.abort();
  pageRequest = new AbortController();
  const { signal } = pageRequest;
  clearTimeout(placeholderTimer);
  const old = keep ? { zones: state.zones, zone: state.zone, dns: state.dns, settings: state.settings, redirects: state.redirects } : null;
  if (refresh) Object.assign(state, { zones: null, zone: {}, dns: {}, settings: {}, redirects: {} });
  refreshButton.disabled = true;
  refreshButton.classList.toggle("spin", keep);
  view.setAttribute("aria-busy", "true");
  $("#load-status").textContent = `${keep ? "Refreshing" : "Loading"} ${label}`;
  view.inert = true;
  if (!keep) {
    if (zoneId && !state.zone[zoneId]) setHeader(label, "", true);
    if (renderedRoute !== route) window.scrollTo(0, 0);
    const show = () => { view.innerHTML = loadingPage(section); };
    if (!view.hasChildNodes()) show();
    else placeholderTimer = setTimeout(show, 110);
  }
  $("#cf-status-btn").hidden = true;
  try {
    if (state.connection == null) state.connection = await api("connection");
    if (signal.aborted) return;
    const replace = route.match(/^#\/token\/(\d+)$/);
    if (!state.connection.connected || route === "#/token" || replace) renderConnect(replace ? +replace[1] : null);
    else if (route.startsWith("#/tools")) await renderTools(route.split("/")[2]);
    else if (route === "#/tunnels") await renderTunnels(refresh);
    else if (route.startsWith("#/audit")) await renderAudit();
    else if (route === "#/status") await renderStatus();
    else if (page === "zone" && zoneId) await renderZone(zoneId, section, keep);
    else await renderZones(refresh);
    if (signal.aborted) return;
    renderedRoute = location.hash;
    reveal(view, keep);
  } catch (e) {
    if (signal.aborted) return;
    if (e.code === "not_connected") return renderConnect();
    if (keep) {
      Object.assign(state, old);
      toast("Refresh failed. Showing previous data.", true);
      return;
    }
    view.innerHTML = `<div class="card empty"><p>${esc(e.message)}</p><button class="btn" id="retry">Try again</button></div>`;
    $("#retry").onclick = () => render();
  } finally {
    if (!signal.aborted) {
      clearTimeout(placeholderTimer);
      view.inert = false;
      view.removeAttribute("aria-busy");
      $("#load-status").textContent = "";
      refreshButton.disabled = false;
      refreshButton.classList.remove("spin");
    }
  }
}

// ---------- connect ----------

const resetData = () => Object.assign(state, { connection: undefined, zones: null, zoneErrors: [], dns: {}, settings: {}, zone: {}, redirects: {} });

function renderConnect(replaceId = null) {
  const c = state.connection || {};
  const adding = c.connected;
  const target = replaceId && c.connections?.find(x => x.id === replaceId);
  setHeader(target ? "Replace token" : adding ? "Add connection" : "Domains", target ? target.label : "", adding);
  hideTabs();
  $("#refresh").hidden = true;
  const err = new URLSearchParams(location.search).get("error");
  const oauthQuery = target ? `?replace=${target.id}` : "";
  view.innerHTML = `
    ${adding ? "" : `<div class="hero">
      <div class="logo">${LOGO}</div>
      <h2>Connect Cloudflare</h2>
      <p>Your DNS records and domain settings, in a layout that works on your phone.</p>
    </div>`}
    ${adding && !target ? '<p class="hint">Add another Cloudflare account or token. Domains from every connection show together on the home screen.</p>' : ""}
    ${err ? `<p class="hint" role="alert" style="color:var(--bad);text-align:center">Cloudflare sign-in didn't finish (${esc(err)}). Try again.</p>` : ""}
    ${c.oauth_available ? `
      <div style="padding:16px 0 0"><a class="btn primary block" id="oauth-link" href="oauth/start${oauthQuery}">Sign in with Cloudflare</a></div>
      <div class="or">or use an API token</div>` : `<h2 class="section-title">Use an API token</h2>`}
    <ol class="card steps">
      <li class="step"><div>
        <p><b>Create a token</b><br><span class="hint" style="margin:0">The link opens Cloudflare with the right permissions already ticked: zones, DNS, zone settings, cache purge, analytics and certificates. Add these by hand for the matching features: Zone → Single Redirect → Edit (redirects), Zone → Zone WAF → Edit (custom rules), Account → Cloudflare Tunnel → Read (tunnels).</span></p>
        <a class="btn" href="${esc(c.token_url)}" target="_blank" rel="noopener">${ICONS.ext} Create token on Cloudflare<span class="visually-hidden"> (opens in a new tab)</span></a>
      </div></li>
      <li class="step"><div>
        <p><b>Paste it here</b></p>
        <form id="token-form" class="form flush" autocomplete="off">
          ${target ? "" : `<label class="field"><span>Name</span><input name="label" maxlength="80" placeholder="${adding ? "Work account" : "Cloudflare"}" autocapitalize="sentences"></label>`}
          <label class="field"><span>API token</span>
            <input name="token" type="password" required minlength="20" autocapitalize="off" spellcheck="false" aria-describedby="token-help"></label>
          <button class="btn primary" type="submit">${target ? "Replace token" : "Connect"}</button>
        </form>
        <p class="hint" id="token-help" style="margin:0">It's checked with Cloudflare, then stored encrypted on the server. It never comes back to the browser.</p>
      </div></li>
    </ol>`;
  const form = $("#token-form");
  if (form.label && $("#oauth-link")) {
    form.label.oninput = () => { $("#oauth-link").href = `oauth/start?label=${encodeURIComponent(form.label.value.trim())}`; };
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button");
    const label = btn.textContent;
    setBusy(btn, true); btn.textContent = "Checking…";
    try {
      if (target) await api(`connections/${target.id}/token`, { method: "PUT", body: { token: form.token.value } });
      else await api("connection/token", { method: "POST", body: { token: form.token.value, label: form.label.value.trim() } });
      resetData();
      history.replaceState(null, "", location.pathname + "#/");
      toast(target ? "Token replaced" : "Connected");
      render();
    } catch (err) {
      toast(err.message, true);
      setBusy(btn, false); btn.textContent = label;
      form.token.focus();
    }
  };
}

// ---------- zones ----------

async function loadZones(refresh = false) {
  if (!state.zones) {
    const data = await api(`zones${refresh ? "?refresh=true" : ""}`);
    state.zones = data.zones;
    state.zoneErrors = data.errors;
  }
  for (const z of state.zones) state.zone[z.id] = z;
  return state.zones;
}

const connectionCount = () => state.connection?.connections?.length || 0;

function zoneRow(z) {
  return `<li class="zone-item"><button class="zone" data-id="${z.id}">
      <span class="fav" aria-hidden="true">${esc(z.name[0].toUpperCase())}</span>
      <span class="meta">
        <span class="name">${z.pinned ? `<span class="pinned" title="Pinned">${ICONS.pin}<span class="visually-hidden">Pinned: </span></span>` : ""}${esc(z.name)}</span>
        <span class="sub">${esc(z.plan.name)} · ${esc(connectionCount() > 1 ? z.connection_label : z.account.name)}</span>
      </span>
      ${statusBadge(z)}
    </button><button class="icon-btn zone-more" data-more="${z.id}" aria-haspopup="dialog" aria-label="Quick actions for ${esc(z.name)}">${ICONS.more}</button></li>`;
}

// ---------- Cloudflare status (cloudflarestatus.com, cached by the server) ----------

const CF_STATUS = { none: "good", minor: "warn", maintenance: "warn", major: "bad", critical: "bad", unknown: "" };

const STATUS_WORDS = {
  operational: ["good", "Operational"], under_maintenance: ["warn", "Maintenance"], degraded_performance: ["warn", "Degraded"],
  partial_outage: ["bad", "Partial outage"], major_outage: ["bad", "Major outage"],
};
const IMPACT = { none: ["", "No impact"], minor: ["warn", "Minor"], major: ["bad", "Major"], critical: ["bad", "Critical"], maintenance: ["warn", "Maintenance"] };
const PHASE = {
  investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved", postmortem: "Postmortem",
  scheduled: "Scheduled", in_progress: "In progress", verifying: "Verifying", completed: "Completed",
};

async function cfStatusSummary() {
  if (!state.cfStatus || Date.now() - state.cfStatus.at > 120000) {
    state.cfStatus = { at: Date.now(), data: await api("cloudflare-status") };
  }
  return state.cfStatus.data;
}

const when = (iso) => iso ? `<time datetime="${esc(iso)}" title="${esc(new Date(iso).toLocaleString())}">${esc(timeAgo(iso))}</time>` : "";
const span = (from, to) => {
  if (!from) return "";
  const opts = { dateStyle: "medium", timeStyle: "short" };
  const a = new Date(from), b = to && new Date(to);
  const sameDay = b && a.toDateString() === b.toDateString();
  return esc(a.toLocaleString(undefined, opts)) + (b ? ` – ${esc(sameDay ? b.toLocaleTimeString(undefined, { timeStyle: "short" }) : b.toLocaleString(undefined, opts))}` : "");
};

function incidentCard(i, { open = true, maintenance = false } = {}) {
  const [tone, impact] = IMPACT[i.impact] || ["", i.impact];
  const updates = i.incident_updates || [];
  const affected = (i.components || []).map((c) => c.name);
  const timeline = updates.length ? `<ol class="timeline">${updates.map((u) => `<li>
      <div class="tl-head"><b>${esc(PHASE[u.status] || u.status)}</b> ${when(u.created_at)}</div>
      ${u.body ? `<p>${esc(u.body)}</p>` : ""}</li>`).join("")}</ol>` : "";
  const affectedList = affected.length ? `<p class="affected"><span>Affects</span> ${affected.length > 6
    ? `${affected.slice(0, 5).map(esc).join(", ")} and ${affected.length - 5} more` : affected.map(esc).join(", ")}</p>` : "";
  const head = `<span class="inc-title"><b>${esc(i.name)}</b>
      <span class="inc-meta"><span class="badge ${tone}">${esc(maintenance ? PHASE[i.status] || i.status : impact)}</span>
      ${maintenance ? span(i.scheduled_for, i.scheduled_until) : `${esc(PHASE[i.status] || i.status)} · ${when(i.resolved_at || i.updated_at || i.created_at)}`}</span></span>`;
  const link = i.shortlink ? `<a class="btn small" href="${esc(i.shortlink)}" target="_blank" rel="noopener">${ICONS.ext} Details<span class="visually-hidden"> on cloudflarestatus.com (opens in a new tab)</span></a>` : "";
  return `<li><details class="incident" ${open ? "open" : ""}><summary>${head}</summary>
    <div class="inc-body">${affectedList}${timeline}${link}</div></details></li>`;
}

async function renderStatus() {
  setHeader("Cloudflare status", "From cloudflarestatus.com", true);
  hideTabs();
  $("#refresh").hidden = false;
  const d = await api("cloudflare-status/details");
  state.cfStatus = { at: Date.now(), data: { indicator: d.indicator, description: d.description, incidents: d.incidents, url: d.url } };
  const tone = CF_STATUS[d.indicator] ?? "";
  const affected = d.groups.flatMap((g) => g.components).filter((c) => c.status !== "operational").length;
  const total = d.groups.reduce((n, g) => n + g.components.length, 0);
  const groupHtml = (g) => {
    const down = g.components.filter((c) => c.status !== "operational");
    const [gt, gw] = STATUS_WORDS[g.status] || ["", g.status];
    return `<li><details class="comp-group" data-group="${esc(g.name.toLowerCase())}">
      <summary><span class="dot ${gt}" aria-hidden="true"></span><span class="label"><b>${esc(g.name)}</b>
        <span>${down.length ? `${down.length} of ${g.components.length} with issues` : `${g.components.length} operational`}</span></span>
        <span class="visually-hidden">${esc(gw)}</span>${ICONS.chev}</summary>
      <ul class="comp-list">${g.components.map((c) => {
        const [ct, cw] = STATUS_WORDS[c.status] || ["", c.status];
        return `<li data-name="${esc(c.name.toLowerCase())}"><span class="dot ${ct}" aria-hidden="true"></span>
          <span class="label"><b>${esc(c.name)}</b>${c.description ? `<span>${esc(c.description)}</span>` : ""}</span>
          <span class="comp-state ${ct}">${esc(cw)}</span></li>`;
      }).join("")}</ul></details></li>`;
  };
  view.innerHTML = `
    <section class="card status-hero ${tone}" aria-labelledby="status-now">
      <span class="big-dot" aria-hidden="true"></span>
      <div><h2 id="status-now">${esc(d.description)}</h2>
      <p>${d.updated_at ? `Updated ${when(d.updated_at)} · ` : ""}${total ? (affected ? `${affected} of ${total} components with issues` : `All ${total} components operational`) : ""}</p></div>
    </section>
    ${d.incidents.length ? `<h2 class="section-title">Active incidents</h2>
      <ul class="card list incidents">${d.incidents.map((i) => incidentCard(i)).join("")}</ul>` : ""}
    ${d.maintenances.length ? `<h2 class="section-title">Scheduled maintenance</h2>
      <ul class="card list incidents">${d.maintenances.map((m) => incidentCard(m, { open: m.status === "in_progress", maintenance: true })).join("")}</ul>` : ""}
    ${d.groups.length ? `<h2 class="section-title" id="comp-title">Components</h2>
      <label class="search">${ICONS.search}<span class="visually-hidden">Search components, for example a city or data center code</span>
        <input id="cq" type="search" placeholder="Search a city, data center or service" autocomplete="off"></label>
      <p class="hint" id="comp-status" role="status"></p>
      <ul class="card list comp-groups" aria-labelledby="comp-title">${d.groups.map(groupHtml).join("")}</ul>` : ""}
    <h2 class="section-title">Past incidents</h2>
    ${d.history.length ? `<ul class="card list incidents">${d.history.map((i) => incidentCard(i, { open: false })).join("")}</ul>`
      : `<div class="card empty">${d.history_available ? "No recent incidents." : "Couldn't load past incidents."}</div>`}
    <a class="btn block see-all" href="${esc(d.url)}" target="_blank" rel="noopener">${ICONS.ext} Open cloudflarestatus.com<span class="visually-hidden"> (opens in a new tab)</span></a>`;
  const q = $("#cq");
  if (!q) return;
  q.oninput = () => {
    const term = q.value.trim().toLowerCase();
    let hits = 0;
    for (const g of view.querySelectorAll(".comp-group")) {
      const groupHit = term && g.dataset.group.includes(term);
      let n = 0;
      for (const li of g.querySelectorAll(".comp-list li")) {
        const show = !term || groupHit || li.dataset.name.includes(term);
        li.hidden = !show;
        if (show) n++;
      }
      g.parentElement.hidden = term && !n;
      g.open = Boolean(term && n && n <= 25);
      hits += n;
    }
    $("#comp-status").textContent = term ? `${hits} component${hits === 1 ? "" : "s"} match` : "";
  };
}

// The header's cloud button: a dot shows the overall state, and it opens the in-app status page.
async function loadCfStatus() {
  const btn = $("#cf-status-btn");
  let data;
  try { data = await cfStatusSummary(); } catch { return; }
  if (!location.hash.match(/^(#\/?)?$/)) return;
  const { indicator, description, incidents } = data;
  btn.className = `icon-btn cf-status-btn ${CF_STATUS[indicator] ?? ""}`;
  const extra = incidents.length ? `, ${incidents.length} open incident${incidents.length > 1 ? "s" : ""}` : "";
  btn.setAttribute("aria-label", `Cloudflare status: ${description}${extra}`);
  btn.title = `Cloudflare: ${description}`;
  btn.hidden = false;
}

// ---------- per-zone quick actions ----------

async function setPinned(z, pinned) {
  try {
    await api(`zones/${z.id}/pin`, { method: "PUT", body: { pinned } });
  } catch (err) { toast(err.message, true); return; }
  z.pinned = pinned;
  if (state.zone[z.id]) state.zone[z.id].pinned = pinned;
  if (state.zones) {
    const order = state.zones.filter(x => x.pinned).concat(state.zones.filter(x => !x.pinned));
    state.zones.splice(0, state.zones.length, ...order);
  }
  toast(pinned ? `Pinned ${z.name}` : `Unpinned ${z.name}`);
}

async function quickActions(z, onDone) {
  openSheet(`<h2 id="sheet-title">${esc(z.name)}</h2>
    <div class="form"><p class="hint" style="margin:-6px 0 4px">Quick actions</p>
    <div id="qa" aria-busy="true">${loadingRows(4)}</div></div>`);
  openedSheet = { kind: "quick", zone: z.id };
  const box = $("#qa");
  let s;
  try { s = await loadSettings(z); } catch (err) { s = {}; if (err.name === "AbortError") return; }
  if (!box.isConnected) return;
  box.removeAttribute("aria-busy");
  const ua = s.security_level?.value === "under_attack";
  const dev = s.development_mode?.value === "on";
  const actions = [
    ["pin", ICONS.pin, z.pinned ? "Unpin" : "Pin to top", z.pinned ? "Move it back in with the other domains" : "Keep this domain at the top of the list", null],
    ["purge", ICONS.bolt, "Purge everything", "Clear all cached files. Your server sees more traffic for a while.", `Purge everything cached for ${z.name}?`],
    ...(s.security_level ? [["uam", ICONS.shield, ua ? "Turn off Under Attack mode" : "Turn on Under Attack mode",
      ua ? "Back to medium security. Visitors stop seeing the check." : "Every visitor sees a short browser check.",
      ua ? `Turn off Under Attack mode for ${z.name}?` : `Turn on Under Attack mode for ${z.name}? Every visitor gets a browser check first.`]] : []),
    ...(s.development_mode ? [["dev", ICONS.code, dev ? "Turn off development mode" : "Turn on development mode",
      dev ? "Use the cache again." : "Bypass the cache for 3 hours.",
      dev ? null : `Turn on development mode for ${z.name}? Visitors bypass the cache for 3 hours.`]] : []),
    ["pause", ICONS.cloud, z.paused ? "Resume Cloudflare" : "Pause Cloudflare",
      z.paused ? "Proxy, cache and protection come back." : "Traffic goes straight to your server. Its IP becomes visible.",
      z.paused ? `Resume Cloudflare for ${z.name}?` : `Pause Cloudflare for ${z.name}? Your server's IP becomes visible.`],
    ["info", ICONS.info, "Domain info", "Registrar, expiry, name servers and technical details", null],
    ["audit", ICONS.log, "Audit log", "Every change made to this domain through cf-dash", null],
  ];
  box.innerHTML = `<ul class="card list quick-actions">${actions.map(([key, icon, label, help]) => `
    <li><button class="row" data-qa="${key}" aria-describedby="qa-${key}">
      <span class="qa-icon" aria-hidden="true">${icon}</span>
      <span class="label"><b>${label}</b><span id="qa-${key}">${help}</span></span></button></li>`).join("")}</ul>
    <a class="btn block" href="#/zone/${z.id}/overview">Open ${esc(z.name)}</a>`;
  $("a", box).onclick = () => closeSheet();
  box.onclick = async (e) => {
    const b = e.target.closest("[data-qa]");
    if (!b) return;
    const [key, , label, , ask] = actions.find(a => a[0] === b.dataset.qa);
    if (ask && !confirm(ask)) return;
    setBusy(b, true);
    try {
      switch (key) {
        case "pin": closeSheet(); await setPinned(z, !z.pinned); break;
        case "info": domainInfo(z, s); return;
        case "audit": closeSheet(); go(`#/audit?zone=${encodeURIComponent(z.name)}`); return;
        case "purge": await api(`zones/${z.id}/purge`, { method: "POST", body: { everything: true } }); toast("Cache purged"); closeSheet(); break;
        case "uam": if (await saveSetting(z, "security_level", ua ? "medium" : "under_attack")) closeSheet(); break;
        case "dev": if (await saveSetting(z, "development_mode", dev ? "off" : "on")) closeSheet(); break;
        case "pause": {
          const upd = await api(`zones/${z.id}/pause`, { method: "PATCH", body: { paused: !z.paused } });
          Object.assign(z, { paused: upd.paused });
          if (state.zone[z.id]) state.zone[z.id].paused = upd.paused;
          toast(upd.paused ? "Paused" : "Cloudflare is back on");
          closeSheet();
          break;
        }
      }
      onDone?.();
    } catch (err) {
      toast(err.message || `${label} failed`, true);
    } finally { if (b.isConnected) setBusy(b, false); }
  };
}

async function renderZones(refresh = false) {
  const n = connectionCount();
  setHeader("Domains", n > 1 ? `${n} connections` : state.connection.connections[0]?.label || "");
  hideTabs();
  $("#refresh").hidden = false;
  const zones = await loadZones(refresh);
  const conns = state.connection.connections;
  if (!conns.some(c => String(c.id) === state.zoneConn)) state.zoneConn = "all";
  view.innerHTML = `
    <label class="search">${ICONS.search}<span class="visually-hidden">Search domains</span><input id="zq" type="search" placeholder="Search domains" autocomplete="off"></label>
    ${n > 1 ? `<div class="chips" id="zc" role="group" aria-label="Show domains from">
      <button class="chip" data-c="all" aria-pressed="${state.zoneConn === "all"}">All</button>
      ${conns.map(c => `<button class="chip" data-c="${c.id}" aria-pressed="${state.zoneConn === String(c.id)}">${esc(c.label)}</button>`).join("")}
    </div>` : ""}
    ${state.zoneErrors.map(e => `<div class="card notice" role="alert"><b>${esc(e.label)}</b> couldn't load: ${esc(e.message)}
      <button class="btn" data-fix="${e.connection_id}">Check connection</button></div>`).join("")}
    <div id="zl"></div>
    <section id="sr" aria-labelledby="sr-title" hidden>
      <h2 class="section-title" id="sr-title">DNS records</h2>
      <p class="hint" id="sr-status" role="status"></p>
      <ul class="card list hits" id="sr-list"></ul>
    </section>
    <div class="actions home-actions">
      <a class="btn" href="#/tools">${ICONS.dns} Bulk tools</a>
      <a class="btn" href="#/tunnels">${ICONS.tunnel} Tunnels</a>
      <a class="btn" href="#/audit">${ICONS.log} Audit log</a>
      <button class="btn" id="settings-btn">${ICONS.plug} Connections</button>
    </div>`;
  const draw = () => {
    const q = $("#zq").value.trim().toLowerCase();
    const list = zones.filter(z => z.name.includes(q) && (state.zoneConn === "all" || String(z.connection_id) === state.zoneConn));
    const pinned = list.filter(z => z.pinned);
    const rest = list.filter(z => !z.pinned);
    const groups = (n > 1 && state.zoneConn === "all"
      ? conns.map(c => [c.label, rest.filter(z => z.connection_id === c.id)])
      : [[pinned.length ? "All domains" : "", rest]]).filter(([, zs]) => zs.length);
    if (pinned.length) groups.unshift(["Pinned", pinned]);
    $("#zl").innerHTML = list.length ? groups.map(([label, zs]) => `
      ${label ? `<h2 class="section-title">${esc(label)}</h2>` : ""}
      <ul class="card list zones" ${label ? `aria-label="${esc(label)}"` : 'aria-label="Domains"'}>${zs.map(zoneRow).join("")}</ul>`).join("")
      : zones.length ? '<p class="hint">No domain names match</p>'
      : '<div class="card empty">No domains on these connections, or the tokens can\'t see them.</div>';
  };
  let searchTimer, searchRequest;
  const searchRecords = () => {
    const q = $("#zq").value.trim();
    clearTimeout(searchTimer);
    searchRequest?.abort();
    const panel = $("#sr");
    if (q.length < 2) { panel.hidden = true; return; }
    panel.hidden = false;
    $("#sr-status").textContent = "Searching records in every domain…";
    $("#sr-list").setAttribute("aria-busy", "true");
    searchTimer = setTimeout(async () => {
      const request = searchRequest = new AbortController();
      try {
        const res = await api(`search?q=${encodeURIComponent(q)}`, { signal: request.signal });
        if (request.signal.aborted || !panel.isConnected) return;
        drawHits(res);
      } catch (error) {
        if (request.signal.aborted || !panel.isConnected) return;
        $("#sr-status").textContent = `Record search failed: ${error.message}`;
        $("#sr-list").innerHTML = "";
      } finally {
        if (searchRequest === request) $("#sr-list")?.removeAttribute("aria-busy");
      }
    }, 280);
  };
  const drawHits = (res) => {
    const shown = res.records.length;
    $("#sr-status").textContent = !res.total_records ? "No records match"
      : `${res.total_records} record${res.total_records === 1 ? "" : "s"} match${shown < res.total_records ? `, showing ${shown}` : ""}`
      + (res.unavailable.length ? `. Couldn't search ${res.unavailable.join(", ")}.` : "");
    $("#sr-list").innerHTML = res.records.map(h => `
      <li><a class="rec hit" href="#/zone/${h.zone_id}/dns/${h.record.id}">
        <span class="type">${esc(h.record.type)}</span>
        <span class="meta">
          <span class="name">${esc(h.record.name)}</span>
          <span class="content">${esc(h.record.content)}</span>
          <span class="where">${esc(h.zone_name)}${connectionCount() > 1 ? ` · ${esc(h.connection_label)}` : ""}${h.record.comment ? ` · ${esc(h.record.comment)}` : ""}</span>
        </span>${ICONS.chev}
      </a></li>`).join("");
  };
  $("#zq").oninput = () => { draw(); searchRecords(); };
  $("#zc")?.addEventListener("click", e => {
    const b = e.target.closest("[data-c]"); if (!b) return;
    state.zoneConn = b.dataset.c;
    for (const chip of b.parentElement.children) chip.setAttribute("aria-pressed", chip === b);
    draw();
  });
  view.onclick = (e) => {
    const more = e.target.closest("[data-more]");
    if (more) return quickActions(state.zone[more.dataset.more], () => {
      if (!$("#zl")) return;
      draw();
      $(`[data-more="${more.dataset.more}"]`)?.focus();
    });
    const b = e.target.closest(".zone");
    if (b) return go(`#/zone/${b.dataset.id}/overview`);
    if (e.target.closest("[data-fix]")) openSettings("connection");
  };
  $("#settings-btn").onclick = () => openSettings("connection");
  draw();
  loadCfStatus();
}

function statusBadge(z) {
  if (z.paused) return '<span class="badge warn">Paused</span>';
  if (z.status === "active") return '<span class="badge good">Active</span>';
  return `<span class="badge warn">${esc(z.status[0].toUpperCase() + z.status.slice(1))}</span>`;
}

function connectionItem(c) {
  const bad = c.status === "error";
  return `<li class="connection" data-id="${c.id}">
    <div class="connection-head">
      <b class="connection-label">${esc(c.label)}</b>
      <span class="badge ${bad ? "bad" : "good"}">${bad ? "Problem" : "Working"}</span>
    </div>
    <p>${esc(c.detail)}${c.checked_at ? ` · checked ${timeAgo(c.checked_at)}` : ` · added ${timeAgo(c.connected_at)}`}</p>
    ${bad ? `<p class="connection-error">${esc(c.error)}</p>` : ""}
    <div class="connection-actions">
      <button class="btn" data-act="rename">Rename</button>
      <button class="btn" data-act="check">Re-check</button>
      <button class="btn" data-act="token">${c.kind === "oauth" ? "Use a token" : "Replace token"}</button>
      <button class="btn danger" data-act="remove">Remove</button>
    </div>
  </li>`;
}

function renderConnections() {
  const list = $("#connection-info");
  const c = state.connection;
  list.innerHTML = c?.connected ? c.connections.map(connectionItem).join("") : '<li><p>Cloudflare is disconnected.</p></li>';
}

async function refreshConnections() {
  state.connection = await api("connection");
  renderConnections();
}

function openSettings(section = "design") {
  const dialog = $("#looks");
  renderConnections();
  $("#add-connection").textContent = state.connection?.connected ? "Add connection" : "Connect";
  $("#add-connection").onclick = () => { dialog.close(); go("#/token"); };
  $("#connection-info").onclick = async e => {
    const button = e.target.closest("[data-act]");
    if (!button) return;
    const item = button.closest("[data-id]");
    const id = +item.dataset.id;
    const conn = state.connection.connections.find(x => x.id === id);
    const act = button.dataset.act;
    if (act === "token") { dialog.close(); return go(`#/token/${id}`); }
    if (act === "rename") return renameConnection(item, conn);
    if (act === "remove" && !confirm(`Remove ${conn.label}? Its stored credentials are deleted from the server and its domains disappear from this app.`)) return;
    setBusy(button, true);
    try {
      if (act === "check") {
        const updated = await api(`connections/${id}/check`, { method: "POST" });
        toast(updated.status === "ok" ? `${updated.label} works` : `${updated.label}: ${updated.error}`, updated.status !== "ok");
      } else {
        await api(`connections/${id}`, { method: "DELETE" });
        toast(`Removed ${conn.label}`);
      }
      const connected = state.connection.connections.length > (act === "remove" ? 1 : 0);
      resetData();
      await refreshConnections();
      if (!connected) { dialog.close(); go("#/"); }
      else if (!location.hash.startsWith("#/zone")) render();
      $("#add-connection").focus();
    } catch (error) {
      toast(error.message, true);
      if (button.isConnected) setBusy(button, false);
    }
  };
  dialog.querySelector(`[aria-controls="${section}"]`).click();
  dialog.showModal();
  dialog.querySelector('[aria-selected="true"]').focus();
}
$("#appearance").onclick = () => openSettings();

function renameConnection(item, conn) {
  const head = $(".connection-head", item);
  head.innerHTML = `<form class="rename"><label class="visually-hidden" for="rename-${conn.id}">Name for ${esc(conn.label)}</label>
    <input id="rename-${conn.id}" value="${esc(conn.label)}" maxlength="80" required>
    <button class="btn primary">Save</button><button class="btn" type="button" data-cancel>Cancel</button></form>`;
  const form = $("form", head), input = $("input", form);
  input.select();
  input.focus();
  $("[data-cancel]", form).onclick = () => { renderConnections(); $(`[data-id="${conn.id}"] [data-act="rename"]`)?.focus(); };
  form.onsubmit = async e => {
    e.preventDefault();
    const label = input.value.trim();
    if (!label) return;
    setBusy(form.querySelector(".primary"), true);
    try {
      await api(`connections/${conn.id}`, { method: "PATCH", body: { label } });
      toast("Renamed");
      resetData();
      await refreshConnections();
      $(`[data-id="${conn.id}"] [data-act="rename"]`)?.focus();
      if (!location.hash.startsWith("#/zone")) render();
    } catch (error) {
      toast(error.message, true);
      setBusy(form.querySelector(".primary"), false);
    }
  };
}

// ---------- zone ----------

const TABS = [
  ["overview", "Overview", ICONS.overview],
  ["dns", "DNS", ICONS.dns],
  ["ssl", "SSL/TLS", ICONS.lock],
  ["caching", "Caching", ICONS.bolt],
  ["redirects", "Redirects", ICONS.redirect],
  ["security", "Security", ICONS.shield],
];

let navbar;
let mountGlass;
let activeZone;
const glassTint = () => 100 - Number($("#glass-tint").value);

function hideTabs() {
  navbar?.destroy();
  navbar = null;
  activeZone = null;
  tabsEl.hidden = true;
}

function showTabs(id, tab) {
  const glass = document.documentElement.dataset.theme === "glass";
  if (glass && !mountGlass) {
    // The standard buttons also work offline if the optional effect isn't cached yet.
    import("./vendor/navbar/index.js").then(module => {
      mountGlass = module.mountLiquidGlassNavbar;
      if (activeZone === id && !navbar && document.documentElement.dataset.theme === "glass") {
        showTabs(id, tabsEl.querySelector("[aria-current]")?.dataset.tab || "overview");
      }
    }).catch(error => console.warn("Glass navigation unavailable", error));
  }
  if (navbar && glass && id === activeZone) {
    const target = tabsEl.querySelector(`[data-tab="${tab}"]`);
    if (target && !target.matches("[aria-current]")) navbar.select(target);
    return;
  }
  hideTabs();
  activeZone = id;
  tabsEl.hidden = false;
  tabsEl.className = glass && mountGlass ? "glass-nav" : "tabs";
  tabsEl.innerHTML = TABS.map(([k, label, icon]) =>
    `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${icon.replace("<svg ", "<svg data-navbar-icon ")}<span data-navbar-label>${label}</span></button>`
  ).join("");
  const navigate = button => {
    const next = `#/zone/${id}/${button.dataset.tab}`;
    if (location.hash === next) {
      window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
    } else go(next);
  };
  tabsEl.onclick = null;
  if (glass && mountGlass) {
    navbar = mountGlass(tabsEl, {
      position: "bottom", equalWidth: true, equalWidthOverflow: "truncate",
      contrast: { glow: false, halo: false },
      animations: { tap: true }, transparency: glassTint(),
      colors: { selected: "var(--blue)", unselected: "var(--text)" },
      onSelect: navigate,
    });
  } else {
    tabsEl.onclick = e => {
      const button = e.target.closest("button");
      if (button) navigate(button);
    };
  }
}

document.addEventListener("designchange", () => {
  if (activeZone) showTabs(activeZone, tabsEl.querySelector("[aria-current]")?.dataset.tab || "overview");
  navbar?.refreshRefraction();
});
$("#wall-blur").addEventListener("change", () => navbar?.refreshRefraction());
$("#glass-tint").addEventListener("input", () => navbar?.setTransparency(glassTint()));

async function renderZone(id, tab, keep) {
  if (!state.zone[id]) state.zone[id] = await api(`zones/${id}`);
  const z = state.zone[id];
  setHeader(z.name, connectionCount() > 1 ? `${z.plan.name} · ${z.connection_label}` : z.plan.name, true);
  $("#refresh").hidden = false;
  showTabs(id, tab);
  const fn = { overview: zoneOverview, dns: zoneDns, ssl: zoneSsl, caching: zoneCaching, redirects: zoneRedirects, security: zoneSecurity }[tab] || zoneOverview;
  await fn(z, keep);
}

// overview

const fmtNum = (n) => Intl.NumberFormat(undefined, { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
const fmtBytes = (b) => {
  const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`;
};

const trafficMetrics = [
  ["requests", "Requests", "#f6821f", fmtNum],
  ["bytes", "Bandwidth", "#3984ee", fmtBytes],
  ["pageViews", "Page views", "#18a487", fmtNum],
  ["threats", "Threats", "#a274ed", fmtNum],
];
let selectedMetric = "requests";

function trendPath(values, max) {
  return values.map((v, i) => {
    if (v == null) return "";
    const x = 100 * i / Math.max(1, values.length - 1);
    return `${values[i - 1] == null ? "M" : "L"}${x},${100 - v / max * 100}`;
  }).join(" ");
}

function trafficDashboard(rows) {
  if (!rows.length) return '<div class="card empty">No traffic data for this period.</div>';
  const total = key => rows.reduce((sum, r) => sum + r.sum[key], 0);
  const metrics = trafficMetrics.map(([key, title, color, format]) => {
    const values = rows.map(r => r.sum[key]);
    const path = trendPath(values, Math.max(1, ...values));
    return `<button class="card metric" style="--series:${color}" data-metric="${key}" aria-pressed="${key === selectedMetric}">
      <span>${title}</span><strong>${format(total(key))}</strong>
      <svg viewBox="0 -5 100 110" preserveAspectRatio="none" aria-hidden="true"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>
    </button>`;
  }).join("");
  const cache = [["requests", "cachedRequests", "Requests cached", fmtNum], ["bytes", "cachedBytes", "Bandwidth cached", fmtBytes]]
    .map(([key, cached, label, format]) => {
      const count = total(key), hits = total(cached);
      const pct = count ? 100 * hits / count : 0;
      return `<div class="cache-line"><div><b>${label}</b><strong>${count ? fmtNum(pct) + "%" : "—"}</strong></div>
        <div class="meter"><div style="width:${Math.min(100, pct)}%"></div></div>
        <small>${format(hits)} of ${format(count)}</small></div>`;
    }).join("");
  return `<div class="metrics">${metrics}</div>
    <div class="card trend"></div>
    <h2 class="section-title">Cache performance</h2><div class="card cache-summary">${cache}</div>`;
}

function drawTrend(rows, days) {
  const panel = $(".trend");
  const [key, title, color, format] = trafficMetrics.find(m => m[0] === selectedMetric);
  const hourly = days === 1;
  const step = hourly ? 3600000 : 86400000;
  const first = Date.parse(rows[0].dimensions.date);
  const last = Date.parse(rows.at(-1).dimensions.date);
  const times = Array.from({ length: 1 + Math.round((last - first) / step) }, (_, i) => first + step * i);
  const byTime = new Map(rows.map(r => [Date.parse(r.dimensions.date), r.sum[key]]));
  const values = times.map(t => byTime.get(t));
  const peak = Math.max(...values.filter(v => v != null));
  const max = peak > 1 ? Math.ceil(peak / 2) * 2 : 1;
  const path = trendPath(values, max);
  const end = times.length - 1;
  const label = (i, full = false) => new Date(times[i]).toLocaleString(undefined, {
    timeZone: "UTC", ...(!hourly || full ? { month: "short", day: "numeric" } : {}),
    ...(hourly ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}),
  });
  const ticks = [...new Set([0, Math.round(end / 2), end])];
  const area = times.length === rows.length && end ? `<path d="${path} L100,100 L0,100 Z" fill="url(#wash)" stroke="none"/>` : "";
  panel.style.setProperty("--series", color);
  panel.innerHTML = `
    <div class="trend-head"><b>${title}</b><span>${hourly ? "Hourly" : "Daily"} · UTC</span></div>
    <div class="reading" aria-live="polite"></div>
    <div class="plot-wrap">
    <div class="scale" aria-hidden="true"><span>${format(max)}</span><span>${max % 2 === 0 ? format(max / 2) : ""}</span><span>0</span></div>
    <div class="plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
          <stop stop-color="currentColor" stop-opacity=".28"/><stop offset="100%" stop-color="currentColor" stop-opacity=".02"/>
        </linearGradient></defs>
        ${area}<path d="${path}" vector-effect="non-scaling-stroke" stroke-width="2.5"/>
      </svg>
      <div class="marker"><i></i></div>
      <input type="range" min="0" max="${end}" aria-label="Inspect ${title.toLowerCase()} by ${hourly ? "hour" : "day"}">
    </div>
    <div class="axis">${ticks.map(i => `<span>${label(i)}</span>`).join("")}</div>
    </div>
    <div class="trend-foot">${rows.length} ${hourly ? (rows.length === 1 ? "complete hour" : "complete hours") : (rows.length === 1 ? "day · today so far" : "days · today so far")} · Drag to inspect</div>`;
  const input = $("input", panel), marker = $(".marker", panel);
  const show = i => {
    const value = values[i];
    const reading = value == null ? "No data" : key === "bytes" ? format(value) : value.toLocaleString();
    $(".reading", panel).textContent = `${value === peak ? "Peak · " : ""}${reading} · ${label(i, true)}`;
    input.setAttribute("aria-valuetext", `${label(i, true)} UTC, ${reading}`);
    marker.style.left = `${end ? i * 100 / end : 0}%`;
    marker.firstChild.hidden = value == null;
    marker.firstChild.style.top = `${100 - 100 * (value ?? 0) / max}%`;
  };
  input.value = values.indexOf(peak);
  input.oninput = () => show(+input.value);
  show(+input.value);
}

function displayTraffic(rows, days) {
  const panel = $("#traffic");
  panel.innerHTML = rows.error
    ? `<div class="card empty">Analytics unavailable · ${esc(rows.error)}</div>`
    : trafficDashboard(rows);
  if (!$(".trend", panel)) return;
  drawTrend(rows, days);
  $(".metrics", panel).onclick = e => {
    const tile = e.target.closest("[data-metric]");
    if (!tile || tile.dataset.metric === selectedMetric) return;
    selectedMetric = tile.dataset.metric;
    for (const button of tile.parentElement.children) button.setAttribute("aria-pressed", button === tile);
    drawTrend(rows, days);
  };
}

async function zoneOverview(z, keep) {
  const days = state.days, signal = pageRequest.signal;
  const activity = api(`activity?zone=${encodeURIComponent(z.name)}&limit=10`).catch(() => null);
  const rows = await api(`zones/${z.id}/analytics?days=${days}`).catch(error => ({ error: error.message }));
  if (signal.aborted) return;
  if (rows.error && keep && $("#traffic")) throw new Error(rows.error);
  view.innerHTML = `
    <div class="range chips">${[1, 7, 30].map((d) => `<button class="chip" data-d="${d}" aria-pressed="${d === state.days}">${d === 1 ? "24 hours" : `${d} days`}</button>`).join("")}</div>
    <div id="traffic"></div>
    <h2 class="section-title">Domain</h2>
    <div class="card"><dl class="kv">
      <dt>Status</dt><dd>${statusBadge(z)}</dd>
      <dt>Nameservers</dt><dd>${z.name_servers.map(esc).join("<br>")}</dd>
      <dt>Account</dt><dd>${esc(z.account.name)}</dd>
      ${z.activated_on ? `<dt>Active since</dt><dd>${new Date(z.activated_on).toLocaleDateString()}</dd>` : ""}
    </dl>
    <ul class="list" style="border-top:1px solid var(--line)"><li class="row">
      <span class="label"><b>Pause Cloudflare</b><span>${z.paused ? "Paused. Traffic goes straight to your server, without proxy, cache or protection." : "Send traffic straight to your server. DNS keeps working."}</span></span>
      <span class="switch"><input type="checkbox" role="switch" id="pause" ${z.paused ? "checked" : ""} aria-label="Pause Cloudflare"><span></span></span>
    </li></ul></div>
    <h2 class="section-title">Recent changes from this app</h2>
    <ul class="card list activity" aria-busy="true"><li><div class="skeleton"></div></li></ul>
    <a class="btn block see-all" href="#/audit?zone=${encodeURIComponent(z.name)}">${ICONS.log} Full audit log for ${esc(z.name)}</a>
    <div class="actions" style="padding:16px 0">
      <a class="btn block" href="https://dash.cloudflare.com/${z.account.id}/${z.name}" target="_blank" rel="noopener">${ICONS.ext} Open in Cloudflare</a>
    </div>`;
  displayTraffic(rows, days);
  const historyList = $(".activity");
  activity.then(entries => {
    if (signal.aborted || !historyList.isConnected) return;
    historyList.innerHTML = !entries ? '<li class="empty">Activity unavailable</li>' : entries.length ? entries.map(a => `
      <li><div class="what">${esc(a.detail)}</div><div class="when">${esc(actionLabel(a.action))} · ${timeAgo(a.at)}</div></li>`).join("")
      : '<li class="empty" style="padding:20px">Nothing changed here yet.</li>';
    historyList.removeAttribute("aria-busy");
    reveal(historyList);
  });
  $("#pause").onchange = async (e) => {
    const paused = e.target.checked;
    if (paused && !confirm(`Pause Cloudflare for ${z.name}? Your server's IP becomes visible.`)) { e.target.checked = false; return; }
    setBusy(e.target, true);
    try {
      const upd = await api(`zones/${z.id}/pause`, { method: "PATCH", body: { paused } });
      Object.assign(z, upd);
      toast(paused ? "Paused" : "Cloudflare is back on");
      setBusy(e.target, false);
      if (e.target.isConnected) render(true);
    } catch (err) { toast(err.message, true); e.target.checked = !paused; setBusy(e.target, false); }
  };
  let latest;
  view.querySelector(".range").onclick = async e => {
    const button = e.target.closest("[data-d]");
    if (!button || button.getAttribute("aria-pressed") === "true") return;
    const days = +button.dataset.d;
    for (const item of button.parentElement.children) item.setAttribute("aria-pressed", item === button);
    latest?.abort();
    const request = latest = new AbortController();
    const cancel = () => request.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const panel = $("#traffic");
    panel.setAttribute("aria-busy", "true");
    try {
      const data = await api(`zones/${z.id}/analytics?days=${days}`, { signal: request.signal });
      if (!panel.isConnected || request.signal.aborted) return;
      state.days = days;
      displayTraffic(data, days);
      reveal(panel, true);
    } catch (error) {
      if (request.signal.aborted || !panel.isConnected) return;
      for (const item of button.parentElement.children) item.setAttribute("aria-pressed", +item.dataset.d === state.days);
      toast(error.message, true);
    } finally {
      signal.removeEventListener("abort", cancel);
      if (latest === request) panel.removeAttribute("aria-busy");
    }
  };
}

const actionLabel = (a) => ({
  access_rule: "IP access rule", "dns.create": "Added record", "dns.update": "Edited record", "dns.delete": "Deleted record",
  setting: "Setting", purge: "Cache purged", "dns.import": "Imported records", firewall: "Custom rule", redirect: "Redirect", zone: "Domain",
  "connection.add": "Connection added", "connection.remove": "Connection removed", "connection.rename": "Connection renamed",
  "connection.token": "Credentials replaced", "template.save": "Template saved", "template.delete": "Template deleted", "template.import": "Templates imported",
})[a] || a;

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
  if (state.dnsFilter.zone !== z.id) state.dnsFilter = { zone: z.id, q: "", type: "All", proxy: "all" };
  const types = ["All", ...new Set(records.map((r) => r.type).sort())];
  if (!types.includes(state.dnsFilter.type)) state.dnsFilter.type = "All";
  const picked = new Set();
  let selecting = false, visible = [];
  view.innerHTML = `
    <label class="search">${ICONS.search}<span class="visually-hidden">Search records</span><input id="dq" type="search" placeholder="Search ${records.length} records" value="${esc(state.dnsFilter.q)}" autocomplete="off"></label>
    <div class="chips" id="dt" role="group" aria-label="Record type">${types.map((t) => `<button class="chip" data-t="${t}" aria-pressed="${t === state.dnsFilter.type}">${t}</button>`).join("")}</div>
    <div class="dns-tools">
      <span id="result-count" role="status"></span>
      <span class="dns-tool-buttons">
        <select id="proxy-filter" aria-label="Proxy status">
          <option value="all">All records</option><option value="on">Proxied</option><option value="off">DNS only</option>
        </select>
        <button class="chip" id="select-mode" aria-pressed="false">Select</button>
      </span>
    </div>
    <ul class="card list" id="dl" aria-label="DNS records"></ul>
    <div class="actions" style="padding:16px 0">
      <button class="btn" id="import">${ICONS.upload} Import</button>
      <a class="btn" href="api/zones/${z.id}/export" download>${ICONS.download} Export</a>
    </div>
    <div class="bulkbar" id="bulkbar" role="region" aria-label="Selected records" hidden>
      <div class="bulk-head"><b id="picked-count" role="status">0 selected</b>
        <span><button class="chip" id="pick-all">Select all shown</button>
        <button class="chip" id="pick-template">Save as template</button></span></div>
      <div class="bulk-actions">
        <button class="btn" data-bulk="proxy-on">Proxy on</button>
        <button class="btn" data-bulk="proxy-off">DNS only</button>
        <button class="btn" data-bulk="ttl">TTL…</button>
        <button class="btn danger" data-bulk="delete">Delete</button>
      </div>
    </div>
    <button class="fab" id="add" aria-label="Add record">${ICONS.plus}</button>`;
  const syncBar = () => {
    $("#bulkbar").hidden = !selecting;
    $("#add").hidden = selecting;
    $("#select-mode").setAttribute("aria-pressed", selecting);
    $("#select-mode").textContent = selecting ? "Done" : "Select";
    $("#picked-count").textContent = `${picked.size} selected`;
    for (const b of $("#bulkbar").querySelectorAll("[data-bulk], #pick-template")) b.disabled = !picked.size;
    const all = visible.length && visible.every(r => picked.has(r.id));
    $("#pick-all").textContent = all ? "Clear selection" : "Select all shown";
    view.classList.toggle("selecting", selecting);
  };
  const draw = () => {
    const q = state.dnsFilter.q.trim().toLowerCase();
    const proxy = state.dnsFilter.proxy;
    visible = records
      .filter((r) => proxy === "all" || Boolean(r.proxied) === (proxy === "on"))
      .filter((r) => state.dnsFilter.type === "All" || r.type === state.dnsFilter.type)
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.content.toLowerCase().includes(q) || (r.comment || "").toLowerCase().includes(q))
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    $("#result-count").textContent = `${visible.length} of ${records.length} records`;
    $("#dl").innerHTML = visible.length ? visible.map((r) => {
      const name = shortName(r.name, z.name);
      return `<li class="rec-item">
        ${selecting ? `<label class="pick"><input type="checkbox" data-pick="${r.id}" ${picked.has(r.id) ? "checked" : ""}><span class="visually-hidden">Select ${esc(r.type)} ${esc(name)}</span></label>` : ""}
        <button class="rec" data-id="${r.id}" ${selecting ? 'tabindex="-1" aria-hidden="true"' : ""}>
          <span class="type">${esc(r.type)}</span>
          <span class="meta">
            <span class="name">${esc(name)}</span>
            <span class="content">${r.priority != null && r.type === "MX" ? `${r.priority} ` : ""}${esc(r.content)}</span>
          </span>
          <span class="visually-hidden">, ${r.proxied ? "proxied" : "DNS only"}. Edit</span>
        </button>
        <button class="cloud ${r.proxied ? "on" : ""}" data-proxy="${r.id}" ${r.proxiable && !selecting ? "" : "disabled"} role="switch" aria-checked="${Boolean(r.proxied)}" aria-label="Proxy ${esc(r.type)} ${esc(name)} through Cloudflare" title="${r.proxied ? "Proxied through Cloudflare" : "DNS only"}">${ICONS.cloud}</button>
      </li>`;
    }).join("") : `<li class="empty">${records.length ? "No records match" : "No DNS records yet"}</li>`;
    syncBar();
  };
  $("#proxy-filter").value = state.dnsFilter.proxy;
  $("#proxy-filter").onchange = e => { state.dnsFilter.proxy = e.target.value; draw(); };
  $("#dq").oninput = (e) => { state.dnsFilter.q = e.target.value; draw(); };
  $("#dt").onclick = (e) => {
    const b = e.target.closest("[data-t]"); if (!b) return;
    state.dnsFilter.type = b.dataset.t;
    $("#dt").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b));
    draw();
  };
  $("#select-mode").onclick = () => {
    selecting = !selecting;
    if (!selecting) picked.clear();
    draw();
    (selecting ? $("#dl input") : $("#select-mode"))?.focus();
  };
  $("#pick-all").onclick = () => {
    const all = visible.every(r => picked.has(r.id));
    for (const r of visible) all ? picked.delete(r.id) : picked.add(r.id);
    draw();
  };
  $("#pick-template").onclick = () => saveAsTemplate(z, records.filter(r => picked.has(r.id)));
  $("#dl").onchange = e => {
    const box = e.target.closest("[data-pick]");
    if (!box) return;
    box.checked ? picked.add(box.dataset.pick) : picked.delete(box.dataset.pick);
    syncBar();
  };
  $("#dl").onclick = async (e) => {
    const proxy = e.target.closest("[data-proxy]");
    if (proxy) {
      const r = records.find((x) => x.id === proxy.dataset.proxy);
      setBusy(proxy, true);
      try {
        const upd = await api(`zones/${z.id}/dns/${r.id}`, { method: "PATCH", body: { proxied: !r.proxied } });
        Object.assign(r, upd);
        toast(upd.proxied ? "Proxied through Cloudflare" : "DNS only");
      } catch (err) { toast(err.message, true); }
      if (proxy.isConnected) { draw(); $(`[data-proxy="${r.id}"]`)?.focus(); }
      return;
    }
    const row = e.target.closest(".rec");
    if (!row) return;
    if (selecting) {
      const box = row.parentElement.querySelector("[data-pick]");
      box.checked = !box.checked;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    } else recordSheet(z, records.find((x) => x.id === row.dataset.id), draw);
  };
  $("#bulkbar").onclick = async e => {
    const button = e.target.closest("[data-bulk]");
    if (!button || !picked.size) return;
    const ids = [...picked];
    const n = `${ids.length} record${ids.length === 1 ? "" : "s"}`;
    const act = button.dataset.bulk;
    let body;
    if (act === "delete") {
      if (!confirm(`Delete ${n} from ${z.name}? This can't be undone.`)) return;
      body = { ids, action: "delete" };
    } else if (act === "ttl") {
      return ttlSheet(n, async ttl => runZoneBulk(z, { ids, action: "ttl", ttl }, `TTL for ${n}`, done));
    } else {
      const on = act === "proxy-on";
      if (!confirm(`${on ? "Proxy" : "Stop proxying"} ${n}? ${on ? "Traffic will go through Cloudflare." : "Your server's IP becomes visible."}`)) return;
      body = { ids, action: "proxy", proxied: on };
    }
    setBusy(button, true);
    await runZoneBulk(z, body, act === "delete" ? `Delete ${n}` : `Proxy for ${n}`, done);
    if (button.isConnected) setBusy(button, false);
  };
  const done = () => {
    if (location.hash === `#/zone/${z.id}/dns`) render();
  };
  $("#add").onclick = () => recordSheet(z, null, draw);
  $("#import").onclick = () => importSheet(z);
  draw();
  if (state.openRecord) {
    const id = state.openRecord;
    state.openRecord = null;
    // Opened from search: show the record, and keep the plain DNS route in history.
    history.replaceState(null, "", `#/zone/${z.id}/dns`);
    renderedRoute = location.hash;
    const rec = records.find(r => r.id === id);
    if (rec) {
      const row = $(`.rec[data-id="${id}"]`);
      row?.scrollIntoView({ block: "center" });
      recordSheet(z, rec, draw);
    } else toast("That record no longer exists", true);
  }
}

async function runZoneBulk(z, body, title, after) {
  try {
    const result = await api(`zones/${z.id}/dns/bulk`, { method: "POST", body });
    delete state.dns[z.id];
    resultsSheet(title, result, after);
  } catch (error) { toast(error.message, true); }
}

function ttlSheet(what, apply) {
  openSheet(`<h2 id="sheet-title">Change TTL</h2>
    <form class="form" id="ttl-form">
      <label class="field"><span>New TTL for ${esc(what)}</span>
        <select name="ttl">${TTLS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
      <p class="hint" style="margin:0">Proxied records always use Auto.</p>
    </form>
    <div class="actions"><button class="btn primary" id="ttl-go">Apply</button></div>`);
  $("#ttl-go").onclick = async e => {
    setBusy(e.currentTarget, true);
    await apply(+$("#ttl-form").ttl.value);
  };
}

// Per-item outcome of a bulk action: one failure never hides the rest.
function resultsSheet(title, result, after) {
  const failed = result.results.filter(r => !r.ok);
  const items = [...failed, ...result.results.filter(r => r.ok)];
  openSheet(`<h2 id="sheet-title">${esc(title)}</h2>
    <p class="result-summary" role="status">${result.succeeded} done${result.failed ? `, <b>${result.failed} failed</b>` : ""}</p>
    <ul class="card list results">${items.map(r => `
      <li class="result ${r.ok ? "ok" : "fail"}">
        <span class="mark" aria-hidden="true">${r.ok ? "✓" : "✕"}</span>
        <span class="meta"><span class="visually-hidden">${r.ok ? "Done" : "Failed"}: </span>
          <b>${esc(r.label)}</b><span>${esc(r.zone_name)}${r.error ? ` · ${esc(r.error)}` : ""}</span></span>
      </li>`).join("")}</ul>
    <div class="actions"><button class="btn primary" id="results-done">Done</button></div>`);
  $("#results-done").onclick = () => closeSheet();
  onSheetClose = after;
}

function recordSheet(z, rec, redraw, draft = null) {
  const r = rec || draft || { type: "A", name: "", content: "", ttl: 1, proxied: true, priority: 10, comment: "" };
  const ttls = TTLS.some(([v]) => v === r.ttl) ? TTLS : [...TTLS, [r.ttl, `${r.ttl} seconds`]];
  openSheet(`
    <h2>${rec ? "Edit record" : draft ? "Duplicate record" : "Add record"}</h2>
    ${rec ? '<div class="actions"><button class="btn" id="copy-value">Copy value</button><button class="btn" id="duplicate">Duplicate</button></div>' : ""}
    <form class="form" id="rf" autocomplete="off">
      <div class="two">
        <label class="field"><span>Type</span><select name="type">${RECORD_TYPES.map((t) => `<option ${t === r.type ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="field"><span>TTL</span><select name="ttl">${ttls.map(([v, l]) => `<option value="${v}" ${v === r.ttl ? "selected" : ""}>${l}</option>`).join("")}</select></label>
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
        <span class="switch"><input type="checkbox" role="switch" name="proxied" ${r.proxied ? "checked" : ""}><span></span></span>
      </label>
      <label class="field"><span>Note</span><input name="comment" value="${esc(r.comment || "")}" placeholder="Optional, only you see this" maxlength="500"></label>
    </form>
    <div class="actions">
      ${rec ? '<button class="btn danger" id="del">Delete</button>' : ""}
      <button class="btn primary" id="save">${rec ? "Save" : "Add record"}</button>
    </div>`);
  const f = $("#rf");
  if (rec) {
    $("#copy-value").onclick = () => copyText(f.content.value);
    $("#duplicate").onclick = () => recordSheet(z, null, redraw, rec);
  }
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
    await submitSheet($("#save"), async () => {
      const list = state.dns[z.id];
      if (rec) Object.assign(rec, await api(`zones/${z.id}/dns/${rec.id}`, { method: "PATCH", body }));
      else list.push(await api(`zones/${z.id}/dns`, { method: "POST", body }));
      return rec ? "Saved" : "Record added";
    }, redraw);
  };
  if (rec) $("#del").onclick = async e => {
    if (!confirm(`Delete ${rec.type} ${rec.name}?`)) return;
    await submitSheet(e.currentTarget, async () => {
      await api(`zones/${z.id}/dns/${rec.id}`, { method: "DELETE" });
      if (state.dns[z.id]) state.dns[z.id] = state.dns[z.id].filter(x => x.id !== rec.id);
      return "Deleted";
    }, () => zoneDns(z));
  };
}

function importSheet(z) {
  openSheet(`
    <h2>Import records</h2>
    <form class="form" id="imf">
      <p class="hint" style="margin:0">Upload a BIND zone file, like the one Export gives you or one from your old DNS host. Records that already exist are skipped.</p>
      <label class="field"><span>Zone file</span><input type="file" name="file" accept=".txt,.zone,.bind,.db,text/plain" required style="padding:10px;height:auto"></label>
      <label class="inline-switch">
        <span><b>Proxy imported records</b><small>Only A, AAAA and CNAME records can be proxied</small></span>
        <span class="switch"><input type="checkbox" role="switch" name="proxied"><span></span></span>
      </label>
    </form>
    <div class="actions"><button class="btn primary" id="imgo">Import</button></div>`);
  $("#imgo").onclick = async (e) => {
    const f = $("#imf");
    if (!f.reportValidity()) return;
    const fd = new FormData();
    fd.append("file", f.file.files[0]);
    fd.append("proxied", f.proxied.checked ? "true" : "false");
    await submitSheet(e.currentTarget, async () => {
      const res = await fetch(`api/zones/${z.id}/import`, { method: "POST", body: fd, headers: { "X-CF-Dash": "1" } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Import failed");
      delete state.dns[z.id];
      return `Added ${data.recs_added} of ${data.total_records_parsed} records`;
    }, () => render(true));
  };
}

// redirects

async function zoneRedirects(z, keep) {
  let rules;
  try {
    rules = state.redirects[z.id] ??= await api(`zones/${z.id}/redirects`);
  } catch (err) {
    if (err.name === "AbortError") return;
    if (keep) throw err;
    view.innerHTML = err.code === "missing_permission" ? missingPermission(err.permission, "Redirects")
      : `<div class="card notice" role="alert">Couldn't load redirects: ${esc(err.message)}</div>`;
    return;
  }
  view.innerHTML = `
    <p class="hint" style="margin:4px 4px 12px">Send visitors from one address to another. The hostname needs a proxied DNS record (orange cloud).</p>
    <ul class="card list" id="rl">${rules.length ? rules.map((r, i) => `
      <li><div class="rec" data-i="${i}" role="button" tabindex="0">
        <span class="type">${r.status_code ?? "—"}</span>
        <span class="meta">
          <span class="name">${r.simple ? esc(r.simple.host + (r.simple.path || "")) : esc(r.description || "Custom rule")}</span>
          <span class="content">→ ${esc(r.target ?? "")}</span>
        </span>
        ${r.enabled ? "" : '<span class="badge">Off</span>'}
      </div></li>`).join("") : '<li class="empty">No redirects yet</li>'}</ul>
    <button class="fab" id="add" aria-label="Add redirect">${ICONS.plus}</button>`;
  $("#rl").onclick = (e) => { const row = e.target.closest("[data-i]"); if (row) redirectSheet(z, rules[+row.dataset.i]); };
  $("#add").onclick = () => redirectSheet(z, null);
}

function redirectSheet(z, rule) {
  if (rule && !rule.simple) {
    openSheet(`<h2>Custom rule</h2>
      <dl class="kv"><dt>When</dt><dd>${esc(rule.expression)}</dd><dt>Go to</dt><dd>${esc(rule.target ?? "")}</dd><dt>Status</dt><dd>${rule.status_code ?? ""}</dd></dl>
      <p class="hint" style="padding:0 16px">This rule uses conditions this app doesn't edit. Change it on Cloudflare.</p>
      <div class="actions"><a class="btn" href="https://dash.cloudflare.com/${z.account.id}/${z.name}/rules/redirect-rules" target="_blank" rel="noopener">${ICONS.ext} Open on Cloudflare</a></div>`);
    return;
  }
  const r = rule?.simple || { host: z.name, path: "", target: "https://", status_code: 301, preserve_query: true, description: "", enabled: true };
  openSheet(`
    <h2>${rule ? "Edit redirect" : "Add redirect"}</h2>
    <form class="form" id="rdf" autocomplete="off">
      <div class="two">
        <label class="field"><span>From host</span><input name="host" value="${esc(r.host)}" required autocapitalize="off" spellcheck="false"></label>
        <label class="field"><span>Path</span><input name="path" value="${esc(r.path || "")}" placeholder="Any path" autocapitalize="off" spellcheck="false"></label>
      </div>
      <label class="field"><span>To URL</span><input name="target" type="url" value="${esc(r.target)}" required autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>Type</span><select name="status_code">
        ${[[301, "301 · Permanent"], [302, "302 · Temporary"], [307, "307 · Temporary, keeps method"], [308, "308 · Permanent, keeps method"]].map(([v, l]) => `<option value="${v}" ${v === r.status_code ? "selected" : ""}>${l}</option>`).join("")}
      </select></label>
      <label class="inline-switch"><span><b>Keep query string</b><small>?utm=… comes along to the new URL</small></span>
        <span class="switch"><input type="checkbox" role="switch" name="preserve_query" ${r.preserve_query ? "checked" : ""}><span></span></span></label>
      <label class="inline-switch"><span><b>On</b></span>
        <span class="switch"><input type="checkbox" role="switch" name="enabled" ${r.enabled ? "checked" : ""}><span></span></span></label>
      <label class="field"><span>Note</span><input name="description" value="${esc(rule ? r.description : "")}" placeholder="Optional" maxlength="500"></label>
    </form>
    <div class="actions">
      ${rule ? '<button class="btn danger" id="del">Delete</button>' : ""}
      <button class="btn primary" id="save">${rule ? "Save" : "Add redirect"}</button>
    </div>`);
  const f = $("#rdf");
  $("#save").onclick = async (e) => {
    if (!f.reportValidity()) return;
    let path = f.path.value.trim();
    if (path && !path.startsWith("/")) path = "/" + path;
    const body = {
      host: f.host.value.trim().toLowerCase(), target: f.target.value.trim(), status_code: +f.status_code.value,
      preserve_query: f.preserve_query.checked, enabled: f.enabled.checked, description: f.description.value.trim(),
      ...(path && { path }),
    };
    await submitSheet(e.currentTarget, async () => {
      state.redirects[z.id] = await api(`zones/${z.id}/redirects${rule ? `/${rule.id}` : ""}`, { method: rule ? "PATCH" : "POST", body });
      return rule ? "Saved" : "Redirect added";
    }, () => zoneRedirects(z));
  };
  if (rule) $("#del").onclick = async e => {
    if (!confirm("Delete this redirect?")) return;
    await submitSheet(e.currentTarget, async () => {
      state.redirects[z.id] = await api(`zones/${z.id}/redirects/${rule.id}`, { method: "DELETE" });
      return "Deleted";
    }, () => zoneRedirects(z));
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
  if (el) setBusy(el, true);
  try {
    const res = await api(`zones/${z.id}/settings/${key}`, { method: "PATCH", body: { value } });
    s[key] = res;
    toast("Saved");
    return true;
  } catch (err) {
    toast(err.message, true);
    if (s[key]) s[key].value = old;
    return false;
  } finally { if (el) setBusy(el, false); }
}

function toggleRow(z, s, key, title, desc, on = "on", off = "off") {
  if (!s[key]) return "";
  return `<li class="row"><span class="label"><b>${title}</b><span>${desc}</span></span>
    <span class="switch"><input type="checkbox" role="switch" data-toggle="${key}" data-on="${on}" data-off="${off}" ${s[key].value === on ? "checked" : ""} ${s[key].editable ? "" : "disabled"} aria-label="${title}"><span></span></span></li>`;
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
      else if (t.dataset.select === "security_level" && t.isConnected) zoneSecurity(z);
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
    <h2 class="section-title">Encryption mode</h2>
    <div class="card"><div class="seg" id="ssl">${SSL_MODES.map(([v, l, d]) => `<button data-v="${v}" aria-pressed="${s.ssl?.value === v}"><b>${l}</b><span>${d}</span></button>`).join("")}</div></div>
    <p class="hint">Full (strict) is the safest choice when your server has a valid certificate.</p>
    <h2 class="section-title">HTTPS</h2>
    <ul class="card list">
      ${toggleRow(z, s, "always_use_https", "Always use HTTPS", "Redirect every HTTP request to HTTPS")}
      ${toggleRow(z, s, "automatic_https_rewrites", "Automatic HTTPS rewrites", "Fix http:// links on your pages")}
      ${toggleRow(z, s, "tls_1_3", "TLS 1.3", "Faster, more secure handshakes", "on", "off")}
      ${selectRow(s, "min_tls_version", "Minimum TLS version", "Older clients below this can't connect", [["1.0", "TLS 1.0"], ["1.1", "TLS 1.1"], ["1.2", "TLS 1.2"], ["1.3", "TLS 1.3"]])}
    </ul>
    <h2 class="section-title">Certificates</h2>
    <ul class="card list" id="certs"><li><div class="skeleton"></div></li></ul>
    <h2 class="section-title">DNSSEC</h2>
    <div class="card" id="dnssec"><div class="skeleton"></div></div>`;
  loadCerts(z);
  loadDnssec(z);
  $("#ssl").onclick = async (e) => {
    const b = e.target.closest("[data-v]"); if (!b || b.getAttribute("aria-pressed") === "true") return;
    if (b.dataset.v === "off" && !confirm("Turn HTTPS off for this domain?")) return;
    if (await saveSetting(z, "ssl", b.dataset.v, b) && b.isConnected) $("#ssl").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
  };
  bindSettings(z);
}

async function loadCerts(z) {
  const el = $("#certs");
  el.setAttribute("aria-busy", "true");
  try {
    const packs = await api(`zones/${z.id}/certificates`);
    if (!el.isConnected) return;
    el.innerHTML = packs.length ? packs.map((p) => {
      const exp = p.certificates.map((c) => c.expires_on).filter(Boolean).sort()[0];
      const days = exp ? Math.round((new Date(exp) - Date.now()) / 864e5) : null;
      const badge = p.status !== "active" ? `<span class="badge warn">${esc(p.status.replaceAll("_", " "))}</span>`
        : days !== null && days < 14 ? `<span class="badge warn">${days} days left</span>` : '<span class="badge good">Active</span>';
      return `<li class="row"><span class="label"><b>${esc(p.hosts.join(", "))}</b>
        <span>${esc(p.type === "universal" ? "Universal" : p.type)}${p.certificate_authority ? ` · ${esc(p.certificate_authority.replace("_", " "))}` : ""}${exp ? ` · renews by ${new Date(exp).toLocaleDateString()}` : ""}</span></span>${badge}</li>`;
    }).join("") : '<li class="empty" style="padding:20px">No certificates on this domain</li>';
    reveal(el);
  } catch (err) {
    if (err.name !== "AbortError" && el.isConnected) el.innerHTML = `<li class="row"><span class="label"><span>Couldn't load: ${esc(err.message)}. The token needs SSL and Certificates read access.</span></span></li>`;
  } finally { el.removeAttribute("aria-busy"); }
}

async function loadDnssec(z) {
  const el = $("#dnssec");
  const draw = (d) => {
    if (!el.isConnected) return;
    const on = d.status === "active", pending = d.status === "pending";
    el.innerHTML = `
      <div class="row"><span class="label"><b>DNSSEC</b><span>${on ? "On. Lookups for this domain are signed." : pending ? "Waiting for the DS record at your registrar." : "Signs DNS answers so they can't be faked."}</span></span>
        <span class="switch"><input type="checkbox" role="switch" id="dsec" ${on || pending ? "checked" : ""} aria-label="DNSSEC"><span></span></span></div>
      ${d.ds && (on || pending) ? `<div style="padding:0 16px 14px"><p class="hint" style="margin:0 0 8px">${pending ? "Add this DS record at your registrar to finish:" : "DS record at your registrar:"}</p>
        <div class="field"><textarea readonly rows="3">${esc(d.ds)}</textarea></div>
        <button class="btn" id="dscopy" style="margin-top:8px">${ICONS.copy} Copy DS record</button></div>` : ""}`;
    $("#dsec").onchange = async (e) => {
      const want = e.target.checked;
      if (!want && !confirm("Turn DNSSEC off? Remove the DS record at your registrar first, or the domain can stop resolving.")) { e.target.checked = true; return; }
      setBusy(e.target, true);
      try { draw(await api(`zones/${z.id}/dnssec`, { method: "PATCH", body: { enabled: want } })); toast("Saved"); }
      catch (err) { toast(err.message, true); e.target.checked = !want; setBusy(e.target, false); }
    };
    $("#dscopy")?.addEventListener("click", () => navigator.clipboard.writeText(d.ds).then(() => toast("Copied")));
  };
  try { const d = await api(`zones/${z.id}/dnssec`); if (el.isConnected) { draw(d); reveal(el); } }
  catch (err) { if (err.name !== "AbortError" && el.isConnected) el.innerHTML = `<div class="row"><span class="label"><span>Couldn't load DNSSEC: ${esc(err.message)}</span></span></div>`; }
}

async function zoneCaching(z) {
  const s = await loadSettings(z);
  const dev = s.development_mode;
  view.innerHTML = `
    <h2 class="section-title">Purge cache</h2>
    <div class="card purge" id="purge-card" aria-busy="true">${loadingRows(1)}</div>
    <h2 class="section-title" id="recent-title" hidden>Recent purges</h2>
    <ul class="card list" id="recent-purges" aria-labelledby="recent-title" hidden></ul>
    <h2 class="section-title">Settings</h2>
    <ul class="card list">
      ${toggleRow(z, s, "development_mode", "Development mode", dev?.value === "on" && dev.time_remaining ? `Bypasses the cache · ${Math.ceil(dev.time_remaining / 60)} min left` : "Bypass the cache for 3 hours while you work")}
      ${selectRow(s, "cache_level", "Caching level", "How query strings affect caching", [["basic", "No query string"], ["simplified", "Ignore query string"], ["aggressive", "Standard"]])}
      ${selectRow(s, "browser_cache_ttl", "Browser cache TTL", "How long browsers keep files", [[0, "Respect headers"], [1800, "30 minutes"], [3600, "1 hour"], [14400, "4 hours"], [28800, "8 hours"], [86400, "1 day"], [604800, "1 week"], [2678400, "1 month"], [31536000, "1 year"]])}
      ${toggleRow(z, s, "always_online", "Always Online", "Show a cached copy when your server is down")}
    </ul>
    <h2 class="section-title">Speed</h2>
    <ul class="card list">
      ${toggleRow(z, s, "brotli", "Brotli", "Smaller files for browsers that support it")}
      ${toggleRow(z, s, "early_hints", "Early Hints", "Let browsers start loading assets sooner")}
      ${toggleRow(z, s, "http3", "HTTP/3", "QUIC for faster connections")}
      ${toggleRow(z, s, "0rtt", "0-RTT", "Faster repeat connections over TLS 1.3")}
      ${toggleRow(z, s, "ipv6", "IPv6", "Answer visitors over IPv6")}
    </ul>`;
  loadPurge(z);
  bindSettings(z);
}

const PURGE_HELP = {
  files: ["URLs to purge", "https://{zone}/style.css", "Full URLs, one per line"],
  hosts: ["Hostnames to purge", "www.{zone}", "Everything cached under these hostnames"],
  prefixes: ["Prefixes to purge", "{zone}/blog/", "Hostname and path, without https://"],
  tags: ["Cache tags to purge", "product-42", "Tags your origin sends in the Cache-Tag header"],
};
const PURGE_NAMES = { files: "URLs", hosts: "Hostnames", prefixes: "Prefixes", tags: "Cache tags" };
const PURGE_ONE = { files: "URL", hosts: "hostname", prefixes: "prefix", tags: "cache tag" };

async function loadPurge(z) {
  const card = $("#purge-card");
  let data;
  try {
    data = await api(`zones/${z.id}/purge`);
  } catch (error) {
    if (error.name === "AbortError" || !card.isConnected) return;
    data = { plan: z.plan.name, recent: [], options: ["files", "hosts", "prefixes", "tags"].map(kind => ({ kind, label: PURGE_NAMES[kind], allowed: true, reason: "", limit: 30 })) };
  }
  if (!card.isConnected) return;
  card.removeAttribute("aria-busy");
  let kind = data.options.find(o => o.allowed)?.kind || "files";
  card.innerHTML = `
    <fieldset class="choice purge-kinds"><legend>Purge by</legend>
      ${data.options.map(o => `<label class="chip-radio"><input type="radio" name="purge-kind" value="${o.kind}" ${o.kind === kind ? "checked" : ""} ${o.allowed ? "" : `disabled aria-describedby="why-${o.kind}"`}> ${esc(o.label)}</label>`).join("")}
    </fieldset>
    ${data.options.filter(o => !o.allowed).map(o => `<p class="hint" id="why-${o.kind}">${esc(o.reason)}.</p>`).join("")}
    <form class="form flush" id="pf" autocomplete="off">
      <label class="field"><span id="purge-label"></span>
        <textarea name="values" rows="3" autocapitalize="off" spellcheck="false" aria-describedby="purge-help"></textarea>
        <span class="help" id="purge-help"></span></label>
    </form>
    <div class="actions flush-x">
      <button class="btn" id="purge-some">Purge</button>
      <button class="btn primary" id="purge-all">Purge everything</button>
    </div>`;
  const form = $("#pf", card);
  const sync = () => {
    const [label, example, help] = PURGE_HELP[kind];
    const limit = data.options.find(o => o.kind === kind).limit;
    $("#purge-label").textContent = label;
    form.values.placeholder = example.replace("{zone}", z.name);
    $("#purge-help").textContent = `${help}. Up to ${limit}.`;
    $("#purge-some").textContent = `Purge these ${kind === "files" ? "URLs" : PURGE_NAMES[kind].toLowerCase()}`;
  };
  card.onchange = e => { if (e.target.name === "purge-kind") { kind = e.target.value; sync(); } };
  sync();
  const send = async (body, button, quiet = false) => {
    setBusy(button, true);
    try {
      await api(`zones/${z.id}/purge`, { method: "POST", body });
      toast("Cache purged");
      if (!quiet) form.values.value = "";
      if (!body.everything) drawRecent(await api(`zones/${z.id}/purge`).then(d => d.recent).catch(() => data.recent));
      return true;
    } catch (error) { toast(error.message, true); return false; }
    finally { if (button.isConnected) setBusy(button, false); }
  };
  $("#purge-all").onclick = e => confirm(`Purge everything cached for ${z.name}? Visitors get slower pages until the cache fills again.`) && send({ everything: true }, e.currentTarget);
  $("#purge-some").onclick = e => {
    const values = form.values.value.split(/[\s,]+/).map(x => x.trim()).filter(Boolean);
    if (!values.length) { form.values.focus(); return toast(`Add at least one ${PURGE_ONE[kind]}`, true); }
    const limit = data.options.find(o => o.kind === kind).limit;
    if (values.length > limit) return toast(`Up to ${limit} at a time`, true);
    send({ [kind]: values }, e.currentTarget);
  };
  const drawRecent = recent => {
    const list = $("#recent-purges");
    if (!list?.isConnected) return;
    list.hidden = $("#recent-title").hidden = !recent.length;
    list.innerHTML = recent.map((r, i) => `<li class="row recent">
      <span class="label"><b>${esc(PURGE_NAMES[r.kind])}</b><span class="mono">${esc(r.values.join(", "))}</span><span>${timeAgo(r.at)}</span></span>
      <button class="btn" data-recent="${i}">Purge again<span class="visually-hidden">: ${esc(r.values.join(", "))}</span></button></li>`).join("");
    list.onclick = e => {
      const b = e.target.closest("[data-recent]");
      if (b) { const r = recent[+b.dataset.recent]; send({ [r.kind]: r.values }, b, true); }
    };
  };
  drawRecent(data.recent);
  reveal(card);
}

const SECURITY_TABS = [["protection", "Protection"], ["rules", "Rules"], ["events", "Events"]];

async function zoneSecurity(z) {
  const tab = SECURITY_TABS.some(([k]) => k === state.securityTab) ? state.securityTab : "protection";
  clearTimeout(placeholderTimer); // the panel loads after this; don't let the placeholder replace it
  view.innerHTML = `
    <div class="range chips tool-tabs sub-tabs" role="tablist" aria-label="Security sections">${SECURITY_TABS.map(([k, label]) =>
      `<button class="chip" role="tab" id="sec-${k}" aria-controls="sec-panel" aria-selected="${k === tab}" tabindex="${k === tab ? 0 : -1}" data-sec="${k}">${label}</button>`).join("")}</div>
    <section id="sec-panel" role="tabpanel" aria-labelledby="sec-${tab}"></section>`;
  const bar = view.querySelector(".sub-tabs");
  const pick = (k, focus = false) => {
    state.securityTab = k;
    zoneSecurity(z).then(() => { if (focus) $(`#sec-${k}`)?.focus(); });
  };
  bar.onclick = (e) => { const b = e.target.closest("[data-sec]"); if (b && b.dataset.sec !== tab) pick(b.dataset.sec); };
  bar.onkeydown = (e) => {
    const i = SECURITY_TABS.findIndex(([k]) => k === tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: SECURITY_TABS.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    pick(SECURITY_TABS[(next + SECURITY_TABS.length) % SECURITY_TABS.length][0], true);
  };
  const panel = $("#sec-panel");
  if (tab === "rules") {
    panel.innerHTML = `
      <h2 class="section-title">IP access rules</h2><div id="access" aria-busy="true">${loadingRows(2)}</div>
      <h2 class="section-title">Custom WAF rules</h2><div id="waf" aria-busy="true">${loadingRows(2)}</div>`;
    loadAccessRules(z, $("#access"));
    loadFirewall(z, $("#waf"));
    return;
  }
  if (tab === "events") {
    panel.innerHTML = `<h2 class="section-title">Recent events <small>· last 24 hours</small></h2><div id="events" aria-busy="true">${loadingRows(3)}</div>`;
    loadEvents(z, $("#events"));
    return;
  }
  panel.innerHTML = loadingRows(3);
  const s = await loadSettings(z);
  if (!panel.isConnected) return;
  const ua = s.security_level?.value === "under_attack";
  panel.innerHTML = `
    <div class="card" style="${ua ? "border-color:var(--orange);background:var(--orange-soft)" : ""}">
      <div class="row">
        <span class="label"><b>Under Attack mode</b><span>${ua ? "On. Visitors see a short check before the site loads." : "Use it when the site is being flooded. Visitors get a short browser check."}</span></span>
        <span class="switch"><input type="checkbox" role="switch" id="uam" ${s.security_level?.editable ? "" : "disabled"} ${ua ? "checked" : ""} aria-label="Under Attack mode"><span></span></span>
      </div>
    </div>
    <h2 class="section-title">Settings</h2>
    <ul class="card list">
      ${selectRow(s, "security_level", "Security level", "How easily visitors get challenged", [["essentially_off", "Essentially off"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["under_attack", "Under attack"]])}
      ${toggleRow(z, s, "browser_check", "Browser Integrity Check", "Check request headers for signs of abusive bots. Some API clients may be blocked.")}
      ${toggleRow(z, s, "email_obfuscation", "Email address obfuscation", "Hide email addresses in HTML from scrapers while keeping them visible to visitors.")}
      ${toggleRow(z, s, "hotlink_protection", "Hotlink protection", "Block other sites from embedding your images. This can affect previews and feeds.")}
    </ul>
    <h2 class="section-title">Bots</h2><div id="bots" aria-busy="true">${loadingRows(1)}</div>`;
  loadBots(z, $("#bots"));
  $("#uam").onchange = async (e) => {
    const on = e.target.checked;
    const ok = await saveSetting(z, "security_level", on ? "under_attack" : "medium", e.target);
    if (!ok) e.target.checked = !on;
    else if (e.target.isConnected) zoneSecurity(z);
  };
  bindSettings(z);
}

// Shared loader for a Security section: busy state, missing permission card, error notice.
async function loadSection(container, path, purpose) {
  if (!container.isConnected) return null;
  container.setAttribute("aria-busy", "true");
  try {
    return await api(path);
  } catch (err) {
    if (err.name === "AbortError") return null;
    if (container.isConnected) {
      container.innerHTML = err.code === "missing_permission" ? missingPermission(err.permission, purpose)
        : `<div class="card notice" role="alert">Couldn't load ${esc(purpose.toLowerCase())}: ${esc(err.message)}</div>`;
    }
    return null;
  } finally { container.removeAttribute("aria-busy"); }
}

async function loadBots(z, container) {
  const bots = await loadSection(container, `zones/${z.id}/bots`, "Bot Fight Mode");
  if (!bots || !container.isConnected) return;
  if (bots.kind !== "fight_mode") {
    container.innerHTML = `<div class="card"><div class="row"><span class="label"><b>${bots.kind === "super" ? "Super Bot Fight Mode" : "Bot Management"}</b>
      <span>${esc(bots.note)}</span></span>
      <a class="btn" href="https://dash.cloudflare.com/${z.account.id}/${z.name}/security/bots" target="_blank" rel="noopener">${ICONS.ext}<span class="visually-hidden">Open bot settings on Cloudflare (opens in a new tab)</span></a></div></div>`;
    return;
  }
  container.innerHTML = `<div class="card"><div class="row">
    <span class="label" id="bfm-label"><b>Bot Fight Mode</b><span>Challenge requests that look like known bots. It can't be skipped by WAF rules, so it may block API clients and monitoring.</span></span>
    <span class="switch"><input type="checkbox" role="switch" id="bfm" ${bots.enabled ? "checked" : ""} aria-labelledby="bfm-label"><span></span></span>
  </div></div>`;
  reveal(container);
  $("#bfm", container).onchange = async (e) => {
    const box = e.target;
    const on = box.checked;
    if (!confirm(on ? `Turn on Bot Fight Mode for ${z.name}? Automated clients may start getting challenged.` : `Turn off Bot Fight Mode for ${z.name}?`)) { box.checked = !on; return; }
    box.disabled = true;
    try {
      const next = await api(`zones/${z.id}/bots`, { method: "PUT", body: { enabled: on } });
      box.checked = next.enabled;
      toast(`Bot Fight Mode ${next.enabled ? "on" : "off"}`);
    } catch (err) {
      box.checked = !on;
      toast(err.code === "missing_permission" ? `Missing permission: ${err.permission}` : err.message, true);
    } finally { box.disabled = false; }
  };
}

const ACCESS_MODES = [
  ["block", "Block"], ["managed_challenge", "Managed challenge"], ["challenge", "Interactive challenge"],
  ["js_challenge", "JS challenge"], ["whitelist", "Allow"],
];
const ACCESS_TARGETS = { ip: "IP", ip6: "IPv6", ip_range: "Range", asn: "ASN", country: "Country" };
const accessMode = (m) => ACCESS_MODES.find(([k]) => k === m)?.[1] || m;
const modeTone = (m) => m === "whitelist" ? "good" : m === "block" ? "bad" : "warn";

async function loadAccessRules(z, container) {
  const rules = await loadSection(container, `zones/${z.id}/access-rules`, "IP access rules");
  if (!rules || !container.isConnected) return;
  container.innerHTML = `<ul class="card list access-rules">${rules.map((r, i) => `<li>
    <button class="row" data-rule="${i}">
      <span class="label"><b class="mono">${esc(r.configuration.value)}</b>
        <span>${esc(ACCESS_TARGETS[r.configuration.target] || r.configuration.target)}${r.scope.type !== "zone" ? " · From the account, read only" : ""}${r.notes ? ` · ${esc(r.notes)}` : ""}</span></span>
      <span class="badge ${modeTone(r.mode)}">${esc(accessMode(r.mode))}</span>${ICONS.chev}
    </button></li>`).join("") || '<li class="empty">No IP access rules yet</li>'}</ul>
    <button class="btn block waf-add" data-rule="new">Add IP access rule</button>`;
  reveal(container);
  container.onclick = (e) => {
    const b = e.target.closest("[data-rule]");
    if (b) accessSheet(z, container, rules[b.dataset.rule]);
  };
}

function accessSheet(z, container, rule) {
  const locked = rule && rule.scope.type !== "zone";
  openSheet(`<h2 id="sheet-title">${rule ? (locked ? "IP access rule" : "Edit IP access rule") : "Add IP access rule"}</h2>
    <form class="form" id="access-form">
      ${rule ? `<div class="field"><span>${esc(ACCESS_TARGETS[rule.configuration.target] || rule.configuration.target)}</span><b class="mono">${esc(rule.configuration.value)}</b></div>`
      : `<label class="field"><span>IP, range, ASN or country</span>
        <input name="value" required maxlength="100" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="203.0.113.7" aria-describedby="access-help"></label>
        <p class="hint" id="access-help">Examples: <code>203.0.113.7</code>, <code>2001:db8::1</code>, <code>198.51.100.0/24</code> (IPv4 /16 or /24, IPv6 /32, /48 or /64), <code>AS13335</code>, <code>NL</code>.</p>`}
      <fieldset class="choice" ${locked ? "disabled" : ""}><legend>Action</legend>
        ${ACCESS_MODES.map(([k, label]) => `<label class="chip-radio"><input type="radio" name="mode" value="${k}" ${(rule?.mode || "block") === k ? "checked" : ""}> ${label}</label>`).join("")}
      </fieldset>
      <label class="field"><span>Note (optional)</span><input name="notes" maxlength="500" value="${esc(rule?.notes || "")}" ${locked ? "disabled" : ""}></label>
      ${locked ? `<p class="hint">This rule is set for the whole account, so change it on Cloudflare.</p><button type="button" class="btn" id="access-close">Done</button>`
      : `<button class="btn primary">${rule ? "Save" : "Add rule"}</button>${rule ? '<button type="button" class="btn danger" id="access-delete">Delete rule</button>' : ""}`}
    </form>`);
  if (locked) { $("#access-close").onclick = closeSheet; return; }
  const form = $("#access-form");
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (data.mode === "block" && !confirm(`Block ${rule ? rule.configuration.value : data.value.trim()} on ${z.name}?`)) return;
    submitSheet($(".primary", form), async () => {
      if (rule) await api(`zones/${z.id}/access-rules/${rule.id}`, { method: "PATCH", body: { mode: data.mode, notes: data.notes } });
      else await api(`zones/${z.id}/access-rules`, { method: "POST", body: { mode: data.mode, value: data.value, notes: data.notes } });
      return rule ? "Rule saved" : "Rule added";
    }, () => loadAccessRules(z, container));
  };
  if (rule) $("#access-delete").onclick = (e) => {
    if (!confirm(`Delete the rule for ${rule.configuration.value}?`)) return;
    submitSheet(e.currentTarget, async () => {
      await api(`zones/${z.id}/access-rules/${rule.id}`, { method: "DELETE" });
      return "Rule deleted";
    }, () => loadAccessRules(z, container));
  };
}

const EVENT_SOURCES = {
  firewallCustom: "Custom rule", firewallManaged: "Managed rules", firewallRules: "Firewall rule", firewallrules: "Firewall rule",
  ip: "IP access rule", iprange: "IP access rule", asn: "IP access rule (ASN)", country: "IP access rule (country)",
  securitylevel: "Security level", bic: "Browser Integrity Check", hot: "Hotlink protection", ratelimit: "Rate limiting",
  botFight: "Bot Fight Mode", botManagement: "Bot management", uablock: "User agent block", zonelockdown: "Zone lockdown",
  waf: "WAF", l7ddos: "DDoS protection", validation: "Request validation", apiShield: "API Shield", dlp: "Data loss prevention",
};
const EVENT_ACTIONS = {
  block: ["bad", "Blocked"], drop: ["bad", "Dropped"], challenge: ["warn", "Challenged"], jschallenge: ["warn", "JS challenge"],
  managed_challenge: ["warn", "Managed challenge"], challenge_solved: ["good", "Challenge solved"], jschallenge_solved: ["good", "Challenge solved"],
  managed_challenge_non_interactive_solved: ["good", "Challenge passed"], managed_challenge_interactive_solved: ["good", "Challenge solved"],
  allow: ["good", "Allowed"], bypass: ["good", "Bypassed"], skip: ["", "Skipped"], log: ["", "Logged"],
};

const EVENTS_PAGE = 15;
const regionNames = (() => { try { return new Intl.DisplayNames(undefined, { type: "region" }); } catch { return null; } })();
function countryName(code) {
  if (!code) return "Unknown country";
  if (code === "T1") return "Tor network";
  if (code === "XX") return "Unknown country";
  try { return regionNames?.of(code.toUpperCase()) || code; } catch { return code; }
}
const eventRule = (ev) => ev.rule_name || ev.description || EVENT_SOURCES[ev.source] || ev.source || "Unknown";
const eventUrl = (ev) => `${ev.clientRequestHTTPHost}${ev.clientRequestPath}${ev.clientRequestQuery || ""}`;

async function loadEvents(z, container) {
  const events = await loadSection(container, `zones/${z.id}/security-events`, "Recent security events");
  if (!events || !container.isConnected) return;
  let shown = EVENTS_PAGE, ipFilter = null;
  const draw = (focusFrom = -1) => {
    const list = ipFilter ? events.filter(ev => ev.clientIP === ipFilter) : events;
    container.innerHTML = !events.length ? '<div class="card empty">No security events in the last 24 hours</div>' : `
      ${ipFilter ? `<div class="filter-chip"><span>Only <b class="mono">${esc(ipFilter)}</b> · ${list.length}</span>
        <button class="icon-btn" id="clear-ip" aria-label="Show events from every IP">${ICONS.close}</button></div>` : ""}
      <p class="hint" role="status">${Math.min(shown, list.length)} of ${list.length} event${list.length === 1 ? "" : "s"}</p>
      <ul class="card list events">${list.slice(0, shown).map((ev, i) => {
        const [tone, label] = EVENT_ACTIONS[ev.action] || ["", ev.action.replaceAll("_", " ")];
        const when = new Date(ev.datetime);
        return `<li><button class="event" data-ev="${events.indexOf(ev)}" ${i === focusFrom ? 'data-focus' : ""}>
          <span class="event-head"><span class="badge ${tone}">${esc(label)}</span>
            <time datetime="${esc(ev.datetime)}">${when.toLocaleString(undefined, { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}</time></span>
          <b class="mono">${esc(ev.clientRequestHTTPMethodName)} ${esc(ev.clientRequestHTTPHost)}${esc(ev.clientRequestPath)}</b>
          <span class="hint">${esc(eventRule(ev))} · ${esc(ev.clientCountryName || "??")} · <span class="mono">${esc(ev.clientIP)}</span></span>
        </button></li>`;
      }).join("")}</ul>
      ${list.length > shown ? `<button class="btn block" id="more-events">Show ${Math.min(EVENTS_PAGE, list.length - shown)} more</button>` : ""}`;
    reveal(container);
    container.querySelector("[data-focus]")?.focus();
  };
  container.onclick = (e) => {
    if (e.target.closest("#more-events")) { const from = shown; shown += EVENTS_PAGE; return draw(from); }
    if (e.target.closest("#clear-ip")) { ipFilter = null; shown = EVENTS_PAGE; return draw(); }
    const b = e.target.closest("[data-ev]");
    if (b) eventSheet(z, events[+b.dataset.ev], (ip) => { ipFilter = ip; shown = EVENTS_PAGE; draw(); container.scrollIntoView({ block: "start" }); });
  };
  draw();
}

// domain info

const SSL_NAMES = { off: "Off", flexible: "Flexible", full: "Full", strict: "Full (strict)" };

function longDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d) ? esc(iso) : `<time datetime="${esc(iso)}">${esc(d.toLocaleDateString(undefined, { dateStyle: "medium" }))}</time>`;
}

function untilText(iso) {
  const days = Math.round((new Date(iso) - Date.now()) / 864e5);
  if (isNaN(days)) return "";
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  return Math.abs(days) >= 60 ? rtf.format(Math.round(days / 30.4), "month") : rtf.format(days, "day");
}

function domainInfo(z, s = {}) {
  const row = (term, value, mono = false) => value ? `<dt>${term}</dt><dd${mono ? ' class="mono"' : ""}>${value}</dd>` : "";
  const copyable = (value) => `<span class="id-copy"><span class="mono" title="${esc(value)}">${esc(value)}</span><button class="btn small" type="button" data-copy="${esc(value)}">${ICONS.copy} Copy<span class="visually-hidden"> ${esc(value)}</span></button></span>`;
  const list = (items) => items?.length ? `<ul class="plain mono">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  const setting = (key, names = { on: "On", off: "Off" }) => s[key] ? esc(names[s[key].value] ?? String(s[key].value)) : "";
  const status = { active: "Active", pending: "Waiting for name servers", initializing: "Setting up", moved: "Moved away", deleted: "Deleted", deactivated: "Deactivated" }[z.status] || z.status;
  const setup = { full: "Full (Cloudflare runs DNS)", partial: "Partial (CNAME setup)", secondary: "Secondary DNS" }[z.type] || z.type;
  openSheet(`<h2 id="sheet-title">${esc(z.name)}</h2>
    <div class="form domain-info">
      <h3 class="section-title">Cloudflare</h3>
      <dl class="detail">
        ${row("Status", esc(status) + (z.paused ? " · paused" : ""))}
        ${row("Setup", esc(setup))}
        ${row("Plan", esc(z.plan?.name || ""))}
        ${row("Account", esc(z.account?.name || ""))}
        ${row("Added", longDate(z.activated_on))}
        ${row("Last changed", longDate(z.modified_on))}
        ${row("Zone ID", copyable(z.id))}
        ${row("Account ID", z.account?.id ? copyable(z.account.id) : "")}
      </dl>
      <h3 class="section-title">Name servers</h3>
      <dl class="detail">
        ${row("Cloudflare", list(z.name_servers))}
        ${row("Before Cloudflare", list(z.original_name_servers))}
      </dl>
      <h3 class="section-title">Registration</h3>
      <div id="info-reg" aria-busy="true">${loadingRows(2)}</div>
      <h3 class="section-title">DNS</h3>
      <div id="info-dns" aria-busy="true">${loadingRows(1)}</div>
      <h3 class="section-title">HTTPS and protocols</h3>
      <dl class="detail">
        ${row("SSL mode", setting("ssl", SSL_NAMES))}
        ${row("Minimum TLS", s.min_tls_version ? "TLS " + esc(s.min_tls_version.value) : "")}
        ${row("TLS 1.3", setting("tls_1_3", { on: "On", off: "Off", zrt: "On with 0-RTT" }))}
        ${row("Always HTTPS", setting("always_use_https"))}
        ${row("HTTP/3", setting("http3"))}
        ${row("0-RTT", setting("0rtt"))}
        ${row("IPv6", setting("ipv6"))}
        ${row("Brotli", setting("brotli"))}
        ${row("Early Hints", setting("early_hints"))}
      </dl>
      <a class="btn block" href="https://dash.cloudflare.com/${esc(z.account?.id || "")}/${esc(z.name)}" target="_blank" rel="noopener">${ICONS.ext} Open on Cloudflare<span class="visually-hidden"> (opens in a new tab)</span></a>
    </div>`);
  openedSheet = { kind: "info", zone: z.id };
  const box = sheet.querySelector(".domain-info");
  box.onclick = (e) => {
    const copy = e.target.closest("[data-copy]");
    if (copy) copyText(copy.dataset.copy);
  };
  const fill = (id, html) => {
    const el = $(id, box);
    if (!el?.isConnected) return;
    el.removeAttribute("aria-busy");
    el.innerHTML = html;
  };
  api(`zones/${z.id}/registration`).then((r) => {
    if (!r.found) return fill("#info-reg", '<p class="hint">The registry for this domain doesn\'t publish RDAP data, so registrar and dates aren\'t available.</p>');
    const mine = new Set((z.name_servers || []).map((n) => n.toLowerCase()));
    const pointed = r.name_servers.length ? r.name_servers.every((n) => mine.has(n)) : null;
    const expires = r.expires ? `${longDate(r.expires)} <span class="hint">${esc(untilText(r.expires))}</span>` : "";
    fill("#info-reg", `<dl class="detail">
      ${row("Registrar", r.registrar ? (r.registrar_url ? `<a href="${esc(r.registrar_url)}" target="_blank" rel="noopener">${esc(r.registrar)}<span class="visually-hidden"> (opens in a new tab)</span></a>` : esc(r.registrar)) : "")}
      ${row("Registered", longDate(r.created))}
      ${row("Expires", expires)}
      ${row("Updated", longDate(r.updated))}
      ${row("Name servers", pointed === null ? "" : pointed ? '<span class="badge good">Point to Cloudflare</span>' : `<span class="badge warn">Not Cloudflare's</span>${list(r.name_servers)}`)}
      ${row("DNSSEC", r.dnssec_signed === null ? "" : r.dnssec_signed ? "Signed at the registry" : "Not signed at the registry")}
      ${row("Registry status", list(r.statuses))}
    </dl>`);
  }).catch((err) => { if (err.name !== "AbortError") fill("#info-reg", `<p class="hint">Couldn't look this up: ${esc(err.message)}</p>`); });
  Promise.allSettled([
    state.dns[z.id] ? Promise.resolve(state.dns[z.id]) : api(`zones/${z.id}/dns`).then((d) => (state.dns[z.id] = d)),
    api(`zones/${z.id}/dnssec`),
  ]).then(([dns, sec]) => {
    let html = "";
    if (dns.status === "fulfilled") {
      const records = dns.value;
      const counts = {};
      for (const r of records) counts[r.type] = (counts[r.type] || 0) + 1;
      const types = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(t)} ${n}`).join(" · ");
      const proxied = records.filter((r) => r.proxied).length;
      const mail = records.filter((r) => r.type === "MX").map((r) => r.content);
      const txt = records.filter((r) => r.type === "TXT" && r.name === z.name).map((r) => r.content.replace(/^"|"$/g, ""));
      const spf = txt.some((t) => t.startsWith("v=spf1"));
      const dmarc = records.some((r) => r.type === "TXT" && r.name === `_dmarc.${z.name}`);
      html += row("Records", `${records.length}${types ? ` <span class="hint">${types}</span>` : ""}`);
      html += row("Proxied", `${proxied} of ${records.filter((r) => PROXIABLE.has(r.type)).length} proxiable`);
      html += row("Mail", mail.length ? list(mail) : "No MX records");
      html += row("SPF · DMARC", `${spf ? "SPF set" : "No SPF"} · ${dmarc ? "DMARC set" : "No DMARC"}`);
      html += row("CAA", records.some((r) => r.type === "CAA") ? "Restricts certificate issuers" : "Any CA may issue");
    } else if (dns.reason?.name !== "AbortError") html += row("Records", `Couldn't load: ${esc(dns.reason.message)}`);
    if (sec.status === "fulfilled") html += row("DNSSEC", esc({ active: "On", pending: "Waiting for DS at registrar", disabled: "Off" }[sec.value.status] || sec.value.status));
    fill("#info-dns", `<dl class="detail">${html}</dl>`);
  });
}

function eventSheet(z, ev, filterByIp) {
  const [tone, label] = EVENT_ACTIONS[ev.action] || ["", ev.action.replaceAll("_", " ")];
  const when = new Date(ev.datetime);
  const row = (term, value, mono = false) => value ? `<dt>${term}</dt><dd${mono ? ' class="mono"' : ""}>${value}</dd>` : "";
  const asn = ev.clientAsn ? `AS${esc(String(ev.clientAsn))}${ev.clientASNDescription ? ` · ${esc(ev.clientASNDescription)}` : ""}` : "";
  const status = [ev.edgeResponseStatus && `${ev.edgeResponseStatus} from Cloudflare`, ev.originResponseStatus && `${ev.originResponseStatus} from your server`].filter(Boolean).join(", ");
  const rule = esc(eventRule(ev));
  const ruleId = ev.ruleId && ev.ruleId !== ev.source ? `<span class="mono clip" title="${esc(ev.ruleId)}">${esc(ev.ruleId)}</span>` : "";
  const referer = ev.clientRefererHost ? `${ev.clientRefererHost}${ev.clientRefererPath || ""}` : "";
  openSheet(`<h2>Security event</h2>
    <div class="form event-detail">
      <div class="event-head"><span class="badge ${tone}">${esc(label)}</span><time datetime="${esc(ev.datetime)}">${esc(when.toLocaleString())} · ${timeAgo(ev.datetime)}</time></div>
      <p class="mono event-url">${esc(ev.clientRequestHTTPMethodName)} ${esc(eventUrl(ev))}</p>
      <dl class="detail">
        ${row("Triggered by", rule)}
        ${row("Rule ID", ruleId)}
        ${row("Visitor IP", `<span class="mono">${esc(ev.clientIP)}</span> <button class="btn small" type="button" data-copy="${esc(ev.clientIP)}">${ICONS.copy} Copy</button>`)}
        ${row("Country", esc(countryName(ev.clientCountryName)))}
        ${row("Network", asn)}
        ${row("IP type", esc(ev.clientIPClass || ""))}
        ${row("Protocol", esc([ev.clientRequestScheme, ev.clientRequestHTTPProtocol].filter(Boolean).join(" · ")))}
        ${row("Response", esc(status))}
        ${row("User agent", esc(ev.userAgent || ""), true)}
        ${row("Referer", esc(referer), true)}
        ${row("Data center", esc(ev.edgeColoName || ""))}
        ${row("Ray ID", ev.rayName ? `<span class="mono">${esc(ev.rayName)}</span> <button class="btn small" type="button" data-copy="${esc(ev.rayName)}">${ICONS.copy} Copy</button>` : "")}
      </dl>
      <div class="actions event-actions">
        <button class="btn danger" type="button" data-act="block">Block this IP</button>
        <button class="btn" type="button" data-act="challenge">Challenge this IP</button>
        <button class="btn" type="button" data-act="filter">Only events from this IP</button>
        <a class="btn" href="https://dash.cloudflare.com/${z.account.id}/${z.name}/security/events" target="_blank" rel="noopener">${ICONS.ext} Open on Cloudflare<span class="visually-hidden"> (opens in a new tab)</span></a>
      </div>
    </div>`);
  sheet.querySelector(".event-detail").onclick = async (e) => {
    const copy = e.target.closest("[data-copy]");
    if (copy) return copyText(copy.dataset.copy);
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "filter") { closeSheet(); return filterByIp(ev.clientIP); }
    const mode = act === "block" ? "block" : "managed_challenge";
    if (!confirm(`${act === "block" ? "Block" : "Challenge"} ${ev.clientIP} on ${z.name}? This adds an IP access rule.`)) return;
    const button = e.target.closest("[data-act]");
    await submitSheet(button, async () => {
      await api(`zones/${z.id}/access-rules`, { method: "POST", body: { mode, value: ev.clientIP, notes: `From a security event${ev.rayName ? ` (Ray ${ev.rayName})` : ""}` } });
      return `${act === "block" ? "Blocked" : "Challenging"} ${ev.clientIP}`;
    }, () => {});
  };
}

// ---------- audit log ----------

const AUDIT_FILTERS = ["q", "zone", "category", "source", "connection", "period"];
const PERIODS = [["", "Any time"], ["1", "Last 24 hours"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"]];
const auditParams = () => new URLSearchParams(location.hash.split("?")[1] || "");

function auditQuery(filters) {
  const q = new URLSearchParams();
  for (const key of AUDIT_FILTERS) {
    const value = filters.get(key);
    if (!value) continue;
    if (key === "period") q.set("since", new Date(Date.now() - +value * 86400000).toISOString());
    else q.set(key, value);
  }
  return q;
}

function dayLabel(d) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== today.getFullYear() && { year: "numeric" }) });
}

function auditItem(e) {
  const at = new Date(e.at);
  const zone = e.zone ? (e.zone_id && state.zone[e.zone_id] ? `<a href="#/zone/${e.zone_id}/overview">${esc(e.zone)}</a>` : esc(e.zone)) : "App-wide";
  return `<li class="audit-item">
    <div class="audit-head"><b>${esc(actionLabel(e.action))}</b>
      <time datetime="${esc(e.at)}" title="${esc(at.toLocaleString())}">${at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</time></div>
    <div class="what">${esc(e.detail)}</div>
    <div class="when">${zone}${e.connection && connectionCount() > 1 ? ` · ${esc(e.connection)}` : ""}${e.source === "mcp" ? ' · <span class="badge source-mcp">MCP</span>' : ""}</div>
  </li>`;
}

async function renderAudit() {
  setHeader("Audit log", "Every change made through this app", true);
  hideTabs();
  $("#refresh").hidden = false;
  const filters = auditParams();
  const [facets] = await Promise.all([api("audit/facets"), state.zones ? null : loadZones().catch(() => null)]);
  if (facets.total) setHeader("Audit log", `${facets.total.toLocaleString()} change${facets.total === 1 ? "" : "s"} since ${new Date(facets.oldest).toLocaleDateString()}`, true);
  const select = (key, label, options) => `<label class="field"><span>${label}</span><select data-filter="${key}">
    ${options.map(([value, text]) => `<option value="${esc(value)}" ${filters.get(key) === value ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
  const counted = (list, all) => [["", all], ...list.map(x => [x.key, `${x.label} (${x.count.toLocaleString()})`])];
  clearTimeout(placeholderTimer); // entries load after this; don't let the placeholder replace them
  view.innerHTML = `
    <label class="search">${ICONS.search}<span class="visually-hidden">Search the audit log</span>
      <input id="aq" type="search" placeholder="Search changes" autocomplete="off" value="${esc(filters.get("q") || "")}"></label>
    <details class="card audit-filters" ${AUDIT_FILTERS.some(k => k !== "q" && filters.get(k)) ? "open" : ""}>
      <summary>Filters<span id="filter-count"></span></summary>
      <div class="filter-grid">
        ${select("zone", "Domain", counted(facets.zones, "All domains"))}
        ${select("category", "Type", counted(facets.categories, "All types"))}
        ${select("period", "When", PERIODS)}
        ${facets.sources.length > 1 || filters.get("source") ? select("source", "Made from", counted(facets.sources, "Web and MCP")) : ""}
        ${facets.connections.length > 1 || filters.get("connection") ? select("connection", "Connection", counted(facets.connections, "All connections")) : ""}
      </div>
      <div class="actions"><button class="btn" id="clear-filters" type="button">Clear filters</button>
        <a class="btn" id="export" download>${ICONS.download} Export CSV</a></div>
    </details>
    <p class="hint" id="audit-status" role="status"></p>
    <div id="audit-list"></div>
    <button class="btn block" id="audit-more" hidden>Show older changes</button>`;
  const list = $("#audit-list");
  const more = $("#audit-more");
  let next = null, items = [], request;

  const draw = () => {
    const groups = [];
    for (const e of items) {
      const label = dayLabel(new Date(e.at));
      if (groups.at(-1)?.[0] !== label) groups.push([label, []]);
      groups.at(-1)[1].push(e);
    }
    list.innerHTML = groups.map(([label, es]) => `<h2 class="section-title">${esc(label)}</h2>
      <ul class="card list activity audit">${es.map(auditItem).join("")}</ul>`).join("")
      || `<div class="card empty">${facets.total ? "No changes match these filters" : "Nothing has been changed through this app yet."}</div>`;
    more.hidden = next == null;
  };

  const load = async (append = false) => {
    request?.abort();
    request = new AbortController();
    const q = auditQuery(filters);
    if (append && next != null) q.set("before", next);
    $("#export").href = `api/audit/export?${auditQuery(filters)}`;
    const active = AUDIT_FILTERS.filter(k => k !== "q" && filters.get(k)).length;
    $("#filter-count").textContent = active ? ` · ${active} on` : "";
    list.setAttribute("aria-busy", "true");
    if (append) setBusy(more, true);
    try {
      const res = await api(`audit?${q}`, { signal: request.signal });
      if (!list.isConnected) return;
      items = append ? items.concat(res.items) : res.items;
      next = res.next_before;
      draw();
      $("#audit-status").textContent = `${items.length} change${items.length === 1 ? "" : "s"} shown${next != null ? ", more below" : ""}`;
    } catch (err) {
      if (err.name === "AbortError") return;
      toast(err.message, true);
    } finally {
      list.removeAttribute("aria-busy");
      if (more.isConnected) setBusy(more, false);
    }
  };

  const update = () => {
    const hash = `#/audit${filters.toString() ? `?${filters}` : ""}`;
    history.replaceState(null, "", hash);
    renderedRoute = hash;
    load();
  };
  view.querySelector(".filter-grid").onchange = (e) => {
    const key = e.target.dataset.filter;
    if (!key) return;
    if (e.target.value) filters.set(key, e.target.value); else filters.delete(key);
    update();
  };
  let timer;
  $("#aq").oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const v = e.target.value.trim();
      if (v) filters.set("q", v); else filters.delete("q");
      update();
    }, 300);
  };
  $("#clear-filters").onclick = () => {
    for (const k of AUDIT_FILTERS) filters.delete(k);
    view.querySelectorAll("[data-filter]").forEach(sel => { sel.value = ""; });
    $("#aq").value = "";
    update();
  };
  more.onclick = () => load(true);
  await load();
}

// ---------- tunnels ----------

const TUNNEL_STATUS = {
  healthy: ["good", "Healthy"], degraded: ["warn", "Degraded"], down: ["bad", "Down"], inactive: ["", "Inactive"],
};

async function renderTunnels(refresh = false) {
  setHeader("Tunnels", "Cloudflare Tunnel · read only", true);
  hideTabs();
  $("#refresh").hidden = false;
  const data = await api(`tunnels${refresh ? "?refresh=true" : ""}`);
  const many = connectionCount() > 1;
  view.innerHTML = data.accounts.map(a => `
    <h2 class="section-title">${esc(a.account_name)}${many ? ` <small>· ${esc(a.connection_label)}</small>` : ""}</h2>
    ${a.missing_permission ? missingPermission(a.missing_permission, "Listing this account's tunnels")
      : a.error ? `<div class="card notice" role="alert">Couldn't load tunnels: ${esc(a.error)}</div>`
      : a.tunnels.length ? `<ul class="card list tunnels">${a.tunnels.map(tunnelItem).join("")}</ul>`
      : '<div class="card empty">No tunnels in this account</div>'}`).join("")
    || '<div class="card empty">No accounts to look in</div>';
}

function tunnelItem(t) {
  const [tone, label] = TUNNEL_STATUS[t.status] || ["", t.status];
  return `<li class="tunnel">
    <div class="tunnel-head"><b>${esc(t.name)}</b><span class="badge ${tone}">${esc(label)}</span></div>
    <p>${t.connectors.length ? t.connectors.map(c => `${esc(c.version || "cloudflared")} · ${esc(c.colos.join(", "))}`).join("<br>") : "No connectors running"}</p>
    <p class="hint">${t.remotely_managed ? "Managed on Cloudflare" : "Managed on the server (hostnames from DNS)"} · ${t.connectors.length} connector${t.connectors.length === 1 ? "" : "s"}</p>
    ${t.hostnames.length ? `<ul class="hostnames" aria-label="Public hostnames of ${esc(t.name)}">${t.hostnames.map(h => `<li>
      ${h.zone_id && h.record_id ? `<a href="#/zone/${h.zone_id}/dns/${h.record_id}">` : "<span>"}
        <b>${esc(h.hostname)}${h.path ? esc(h.path) : ""}</b>
        <small>${h.service ? `→ ${esc(h.service)}` : ""}${h.zone_id ? (h.record_id ? (h.routed ? " · DNS record" : " · DNS record points elsewhere") : " · no DNS record") : " · zone not connected"}</small>
      ${h.zone_id && h.record_id ? `${ICONS.chev}</a>` : "</span>"}</li>`).join("")}</ul>` : ""}
  </li>`;
}

// Shared "missing permission: X" state, like the WAF rules section.
function missingPermission(permission, purpose) {
  return `<div class="card notice missing" role="note">
    <b>Missing permission: ${esc(permission)}</b>
    <span>${esc(purpose)} needs this permission on your API token. Edit the token on Cloudflare, add it, then refresh.</span>
    <a class="btn" href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">${ICONS.ext} Edit tokens on Cloudflare<span class="visually-hidden"> (opens in a new tab)</span></a>
  </div>`;
}

// ---------- tools: work across domains ----------

const TOOL_TABS = [["add", "Add records"], ["replace", "Replace"], ["templates", "Templates"]];

async function renderTools(section = "add") {
  if (!TOOL_TABS.some(([k]) => k === section)) section = "add";
  setHeader("Bulk tools", "Work across domains", true);
  hideTabs();
  $("#refresh").hidden = true;
  const zones = await loadZones();
  // The panel below fills in after more loading; the placeholder must not wipe it meanwhile.
  clearTimeout(placeholderTimer);
  view.innerHTML = `
    <div class="range chips tool-tabs" role="tablist" aria-label="Bulk tools">${TOOL_TABS.map(([k, label]) =>
      `<button class="chip" role="tab" id="tool-${k}" aria-controls="tool-panel" aria-selected="${k === section}" tabindex="${k === section ? 0 : -1}" data-tool="${k}">${label}</button>`).join("")}</div>
    <section id="tool-panel" role="tabpanel" aria-labelledby="tool-${section}"></section>`;
  const tabs = [...view.querySelectorAll("[data-tool]")];
  view.querySelector(".tool-tabs").onclick = e => {
    const b = e.target.closest("[data-tool]");
    if (b && b.dataset.tool !== section) go(`#/tools/${b.dataset.tool}`);
  };
  view.querySelector(".tool-tabs").onkeydown = e => {
    const i = tabs.findIndex(t => t.dataset.tool === section);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    const tab = tabs[(next + tabs.length) % tabs.length];
    go(`#/tools/${tab.dataset.tool}`);
  };
  const panel = $("#tool-panel");
  if (section === "add") toolAdd(panel, zones);
  else if (section === "replace") toolReplace(panel, zones);
  else await toolTemplates(panel, zones);
}

// A searchable list of checkboxes, grouped by connection when there are several.
function zonePicker(container, zones, selected, { legend = "Domains", onChange } = {}) {
  const many = connectionCount() > 1;
  container.innerHTML = `<fieldset class="picker">
    <legend>${esc(legend)} <span class="picker-count" role="status"></span></legend>
    <div class="picker-tools">
      <label class="search compact">${ICONS.search}<span class="visually-hidden">Filter domains</span><input type="search" placeholder="Filter domains" autocomplete="off"></label>
      <button type="button" class="chip" data-all>Select all</button>
    </div>
    <ul class="picker-list"></ul></fieldset>`;
  const input = $("input", container), list = $(".picker-list", container);
  const shown = () => zones.filter(z => z.name.includes(input.value.trim().toLowerCase()));
  const sync = () => {
    $(".picker-count", container).textContent = `(${selected.size} of ${zones.length} selected)`;
    const vis = shown();
    $("[data-all]", container).textContent = vis.length && vis.every(z => selected.has(z.id)) ? "Clear" : "Select all";
    onChange?.();
  };
  const draw = () => {
    const vis = shown();
    list.innerHTML = vis.map(z => `<li><label class="pick-row">
      <input type="checkbox" value="${z.id}" ${selected.has(z.id) ? "checked" : ""}>
      <span><b>${esc(z.name)}</b>${many ? `<small>${esc(z.connection_label)}</small>` : ""}</span></label></li>`).join("")
      || '<li class="hint">No domains match</li>';
    sync();
  };
  input.oninput = draw;
  list.onchange = e => { e.target.checked ? selected.add(e.target.value) : selected.delete(e.target.value); sync(); };
  $("[data-all]", container).onclick = () => {
    const vis = shown(), all = vis.every(z => selected.has(z.id));
    for (const z of vis) all ? selected.delete(z.id) : selected.add(z.id);
    draw();
  };
  draw();
}

function recordRowHtml(r = { type: "A", name: "", content: "", ttl: 1, proxied: false, priority: 10 }, i = 0) {
  return `<fieldset class="draft" data-row>
    <legend>Record ${i + 1}</legend>
    <div class="two">
      <label class="field"><span>Type</span><select name="type">${RECORD_TYPES.map(t => `<option ${t === r.type ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="field"><span>TTL</span><select name="ttl">${TTLS.map(([v, l]) => `<option value="${v}" ${v === r.ttl ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    </div>
    <label class="field"><span>Name</span><input name="name" value="${esc(r.name)}" placeholder="@ for the domain itself" required autocapitalize="off" spellcheck="false"></label>
    <label class="field"><span>Content</span><textarea name="content" rows="2" required autocapitalize="off" spellcheck="false">${esc(r.content)}</textarea></label>
    <label class="field" data-prio><span>Priority</span><input name="priority" type="number" min="0" max="65535" value="${r.priority ?? 10}"></label>
    <label class="inline-switch" data-proxy><span><b>Proxy through Cloudflare</b></span>
      <span class="switch"><input type="checkbox" role="switch" role="switch" name="proxied" ${r.proxied ? "checked" : ""}><span></span></span></label>
    <button type="button" class="btn danger" data-remove>Remove record ${i + 1}</button>
  </fieldset>`;
}

function syncDraft(row) {
  const t = row.querySelector("[name=type]").value;
  row.querySelector("[data-prio]").hidden = !["MX", "URI"].includes(t);
  row.querySelector("[data-proxy]").hidden = !PROXIABLE.has(t);
}

function readDrafts(container) {
  return [...container.querySelectorAll("[data-row]")].map(row => {
    const f = name => row.querySelector(`[name=${name}]`);
    const type = f("type").value;
    return {
      type, name: f("name").value.trim() || "@", content: f("content").value.trim(), ttl: +f("ttl").value,
      ...(PROXIABLE.has(type) && { proxied: f("proxied").checked }),
      ...(["MX", "URI"].includes(type) && { priority: +f("priority").value }),
    };
  });
}

function bindDrafts(container, rows) {
  const draw = (focusLast = false) => {
    container.innerHTML = rows.map((r, i) => recordRowHtml(r, i)).join("");
    container.querySelectorAll("[data-row]").forEach(syncDraft);
    container.querySelectorAll("[data-remove]").forEach(b => { b.hidden = rows.length === 1; });
    if (focusLast) container.querySelector("[data-row]:last-child [name=name]")?.focus();
  };
  container.onchange = e => { if (e.target.name === "type") syncDraft(e.target.closest("[data-row]")); };
  container.onclick = e => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    const keep = readDrafts(container);
    keep.splice([...container.querySelectorAll("[data-row]")].indexOf(b.closest("[data-row]")), 1);
    rows.splice(0, rows.length, ...keep);
    draw();
    container.querySelector("[name=name]")?.focus();
  };
  draw();
  return { add() { rows.splice(0, rows.length, ...readDrafts(container), undefined); draw(true); }, redraw: draw };
}

function toolAdd(panel, zones) {
  const selected = new Set();
  const rows = [undefined];
  panel.innerHTML = `
    <p class="hint">Add the same records to several domains. Names are relative to each domain: <code>@</code> is the domain itself, <code>www</code> becomes www.<i>domain</i>. <code>{domain}</code> in the content becomes the domain name.</p>
    <div id="add-zones" class="card pad"></div>
    <h2 class="section-title">Records</h2>
    <form id="drafts" class="card pad form flush" novalidate></form>
    <div class="actions flush-x">
      <button class="btn" id="draft-more">${ICONS.plus} Another record</button>
      <button class="btn primary" id="add-go">Add records</button>
    </div>`;
  const button = $("#add-go");
  zonePicker($("#add-zones"), zones, selected, {
    legend: "Add to", onChange: () => { button.textContent = selected.size ? `Add to ${selected.size} domain${selected.size === 1 ? "" : "s"}` : "Add records"; },
  });
  const drafts = bindDrafts($("#drafts"), rows);
  $("#draft-more").onclick = () => drafts.add();
  button.onclick = async () => {
    if (!selected.size) return toast("Pick at least one domain", true);
    if (!$("#drafts").reportValidity()) return;
    const records = readDrafts($("#drafts"));
    const n = records.length * selected.size;
    if (!confirm(`Create ${n} record${n === 1 ? "" : "s"}: ${records.length} in each of ${selected.size} domain${selected.size === 1 ? "" : "s"}?`)) return;
    setBusy(button, true);
    try {
      const result = await api("dns/bulk-add", { method: "POST", body: { zone_ids: [...selected], records } });
      state.dns = {};
      resultsSheet(`Added records`, result);
    } catch (error) { toast(error.message, true); }
    finally { setBusy(button, false); }
  };
}

function toolReplace(panel, zones) {
  const selected = new Set(zones.map(z => z.id));
  panel.innerHTML = `
    <p class="hint">Find records by their content, for example every record pointing at an old IP. You see every match before anything changes.</p>
    <form class="card pad form flush" id="find-form" autocomplete="off">
      <label class="field"><span>Find content</span><input name="find" required placeholder="192.0.2.1" autocapitalize="off" spellcheck="false"></label>
      <fieldset class="choice"><legend>Match</legend>
        <label><input type="radio" name="mode" value="exact" checked> Whole value</label>
        <label><input type="radio" name="mode" value="contains"> Contains</label></fieldset>
      <fieldset class="choice"><legend>Then</legend>
        <label><input type="radio" name="action" value="replace" checked> Replace</label>
        <label><input type="radio" name="action" value="delete"> Delete records</label></fieldset>
      <label class="field" id="replace-field"><span id="replace-label">Replace with</span><input name="replace" placeholder="198.51.100.1" autocapitalize="off" spellcheck="false"></label>
      <label class="field"><span>Record type</span><select name="type"><option value="">Any type</option>${RECORD_TYPES.map(t => `<option>${t}</option>`).join("")}</select></label>
      <details class="condition"><summary>Limit to some domains</summary><div id="find-zones"></div></details>
      <button class="btn primary">Preview matches</button>
    </form>
    <div id="preview"></div>`;
  const form = $("#find-form");
  zonePicker($("#find-zones"), zones, selected, { legend: "Search in" });
  const sync = () => {
    const replacing = form.action.value === "replace";
    $("#replace-field").hidden = !replacing;
    form.replace.required = replacing;
    $("#replace-label").textContent = form.mode.value === "exact" ? "Replace whole value with" : "Replace the matching part with";
  };
  form.onchange = sync; sync();
  form.onsubmit = async e => {
    e.preventDefault();
    if (!selected.size) return toast("Pick at least one domain", true);
    const query = {
      find: form.find.value.trim(), mode: form.mode.value, ...(form.type.value && { type: form.type.value }),
      ...(form.action.value === "replace" && { replace: form.replace.value.trim() }),
      ...(selected.size < zones.length && { zone_ids: [...selected] }),
    };
    const button = form.querySelector(".primary");
    setBusy(button, true);
    try {
      const res = await api("dns/find", { method: "POST", body: query });
      drawPreview(res, query, form.action.value);
    } catch (error) { toast(error.message, true); }
    finally { setBusy(button, false); }
  };
  const drawPreview = (res, query, action) => {
    const box = $("#preview");
    const chosen = new Set(res.matches.map((_, i) => i));
    const verb = action === "delete" ? "Delete" : "Change";
    box.innerHTML = `<h2 class="section-title" id="preview-title" tabindex="-1">${res.matches.length} match${res.matches.length === 1 ? "" : "es"} in ${res.zones_searched} domain${res.zones_searched === 1 ? "" : "s"}</h2>
      ${res.unavailable.length ? `<p class="hint" role="alert">Couldn't search: ${esc(res.unavailable.join(", "))}</p>` : ""}
      ${res.matches.length ? `<ul class="card list preview-list">${res.matches.map((m, i) => `
        <li><label class="pick-row">
          <input type="checkbox" data-i="${i}" checked>
          <span><small>${esc(m.zone_name)} · ${esc(m.record.type)}</small><b>${esc(m.record.name)}</b>
            <span class="diff"><del><span class="visually-hidden">Now: </span>${esc(m.record.content)}</del>${m.new_content != null ? `<ins><span class="visually-hidden">Becomes: </span>${esc(m.new_content)}</ins>` : ""}</span></span>
        </label></li>`).join("")}</ul>
        <div class="actions flush-x"><button class="btn ${action === "delete" ? "danger" : "primary"}" id="apply-go"></button></div>` : '<div class="card empty">Nothing matches</div>'}`;
    $("#preview-title").focus();
    const apply = $("#apply-go");
    if (!apply) return;
    const label = () => {
      apply.textContent = `${verb} ${chosen.size} record${chosen.size === 1 ? "" : "s"}`;
      apply.disabled = !chosen.size;
    };
    label();
    $(".preview-list", box).onchange = e => { e.target.checked ? chosen.add(+e.target.dataset.i) : chosen.delete(+e.target.dataset.i); label(); };
    apply.onclick = async () => {
      const items = [...chosen].map(i => res.matches[i]).map(m => ({ zone_id: m.zone_id, record_id: m.record.id, content: m.record.content }));
      if (!confirm(`${verb} ${items.length} record${items.length === 1 ? "" : "s"}? Each one is checked again before it changes.`)) return;
      setBusy(apply, true);
      try {
        const result = await api("dns/apply", { method: "POST", body: { action, find: query.find, mode: query.mode, replace: query.replace, items } });
        state.dns = {};
        resultsSheet(action === "delete" ? "Deleted records" : "Replaced content", result, () => form.requestSubmit());
      } catch (error) { toast(error.message, true); setBusy(apply, false); }
    };
  };
}

// Starting points; check them against the provider's current instructions.
const EXAMPLE_TEMPLATES = [
  { name: "Fastmail MX + SPF + DKIM", description: "Mail hosted at Fastmail", records: [
    { type: "MX", name: "@", content: "in1-smtp.messagingengine.com", priority: 10, ttl: 1 },
    { type: "MX", name: "@", content: "in2-smtp.messagingengine.com", priority: 20, ttl: 1 },
    { type: "TXT", name: "@", content: "v=spf1 include:spf.messagingengine.com ?all", ttl: 1 },
    { type: "CNAME", name: "fm1._domainkey", content: "fm1.{domain}.dkim.fmhosted.com", ttl: 1, proxied: false },
    { type: "CNAME", name: "fm2._domainkey", content: "fm2.{domain}.dkim.fmhosted.com", ttl: 1, proxied: false },
    { type: "CNAME", name: "fm3._domainkey", content: "fm3.{domain}.dkim.fmhosted.com", ttl: 1, proxied: false },
  ] },
  { name: "Vercel", description: "Apex and www on Vercel", records: [
    { type: "A", name: "@", content: "76.76.21.21", ttl: 1, proxied: false },
    { type: "CNAME", name: "www", content: "cname.vercel-dns.com", ttl: 1, proxied: false },
  ] },
];

async function toolTemplates(panel, zones) {
  const templates = await api("templates");
  const edit = state.templateEdit;
  state.templateEdit = null;
  if (edit) return templateEditor(panel, zones, edit === "new" ? null : edit);
  const apply = state.templateApply && templates.find(t => t.id === state.templateApply);
  state.templateApply = null;
  if (apply) return templateApply(panel, zones, apply);
  panel.innerHTML = `
    <p class="hint">Save sets of records and add them to any domain. Use <code>{domain}</code> for the domain name and <code>{sub}</code> for a subdomain you pick when applying.</p>
    <ul class="card list templates">${templates.map(t => `
      <li class="template" data-id="${t.id}">
        <div class="template-head"><b>${esc(t.name)}</b><span class="badge">${t.records.length} record${t.records.length === 1 ? "" : "s"}</span></div>
        ${t.description ? `<p>${esc(t.description)}</p>` : ""}
        <p class="template-preview">${t.records.slice(0, 4).map(r => `${esc(r.type)} ${esc(r.name)}`).join(" · ")}${t.records.length > 4 ? " …" : ""}</p>
        <div class="template-actions">
          <button class="btn primary" data-t="apply">Apply<span class="visually-hidden"> ${esc(t.name)}</span></button>
          <button class="btn" data-t="edit">Edit<span class="visually-hidden"> ${esc(t.name)}</span></button>
          <button class="btn danger" data-t="delete">Delete<span class="visually-hidden"> ${esc(t.name)}</span></button>
        </div>
      </li>`).join("") || '<li class="empty">No templates yet</li>'}</ul>
    <div class="actions flush-x">
      <button class="btn primary" id="tpl-new">${ICONS.plus} New template</button>
      <button class="btn" id="tpl-import">${ICONS.upload} Import</button>
      <a class="btn" href="api/templates/export" download>${ICONS.download} Export</a>
    </div>
    <input type="file" id="tpl-file" accept="application/json,.json" hidden>
    <h2 class="section-title">Examples</h2>
    <ul class="card list">${EXAMPLE_TEMPLATES.map((t, i) => `
      <li class="row"><span class="label"><b>${esc(t.name)}</b><span>${esc(t.description)} · check the provider's current values</span></span>
        <button class="btn" data-example="${i}" ${templates.some(x => x.name === t.name) ? "disabled" : ""}>Add<span class="visually-hidden"> ${esc(t.name)}</span></button></li>`).join("")}</ul>`;
  const reload = () => toolTemplates(panel, zones);
  panel.onclick = async e => {
    const example = e.target.closest("[data-example]");
    if (example) {
      setBusy(example, true);
      try { await api("templates", { method: "POST", body: EXAMPLE_TEMPLATES[+example.dataset.example] }); toast("Template added"); await reload(); }
      catch (error) { toast(error.message, true); setBusy(example, false); }
      return;
    }
    const button = e.target.closest("[data-t]");
    if (!button) return;
    const t = templates.find(x => x.id === +button.closest("[data-id]").dataset.id);
    if (button.dataset.t === "apply") { state.templateApply = t.id; return reload(); }
    if (button.dataset.t === "edit") { state.templateEdit = t; return reload(); }
    if (!confirm(`Delete the template ${t.name}? Domains that used it keep their records.`)) return;
    setBusy(button, true);
    try { await api(`templates/${t.id}`, { method: "DELETE" }); toast("Template deleted"); await reload(); $("#tpl-new")?.focus(); }
    catch (error) { toast(error.message, true); setBusy(button, false); }
  };
  $("#tpl-new").onclick = () => { state.templateEdit = "new"; reload(); };
  $("#tpl-import").onclick = () => $("#tpl-file").click();
  $("#tpl-file").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const res = await api("templates/import", { method: "POST", body: Array.isArray(data) ? { templates: data } : data });
      toast(`Imported: ${res.created} new, ${res.updated} replaced`);
      await reload();
    } catch (error) {
      toast(error instanceof SyntaxError ? "That file isn't JSON" : error.message, true);
    }
  };
}

function templateEditor(panel, zones, t) {
  const rows = t ? t.records.map(r => ({ ...r })) : [undefined];
  panel.innerHTML = `
    <h2 class="section-title" id="tpl-title" tabindex="-1">${t?.id ? `Edit ${esc(t.name)}` : "New template"}</h2>
    <form class="card pad form flush" id="tpl-meta" autocomplete="off">
      <label class="field"><span>Name</span><input name="name" required maxlength="100" value="${esc(t?.name || "")}" placeholder="Fastmail MX + SPF + DKIM"></label>
      <label class="field"><span>Description</span><input name="description" maxlength="500" value="${esc(t?.description || "")}" placeholder="Optional"></label>
    </form>
    <p class="hint">Names: <code>@</code> for the domain, <code>mail</code>, <code>{sub}</code> or <code>{sub}.app</code>. Content can use <code>{domain}</code> and <code>{sub}</code>.</p>
    <form id="drafts" class="card pad form flush" novalidate></form>
    <div class="actions flush-x">
      <button class="btn" id="draft-more">${ICONS.plus} Another record</button>
      <button class="btn" id="tpl-cancel">Cancel</button>
      <button class="btn primary" id="tpl-save">Save template</button>
    </div>`;
  const drafts = bindDrafts($("#drafts"), rows);
  $("#tpl-title").focus();
  $("#draft-more").onclick = () => drafts.add();
  $("#tpl-cancel").onclick = () => toolTemplates(panel, zones);
  $("#tpl-save").onclick = async e => {
    const meta = $("#tpl-meta");
    if (!meta.reportValidity() || !$("#drafts").reportValidity()) return;
    const body = { name: meta.name.value.trim(), description: meta.description.value.trim(), records: readDrafts($("#drafts")) };
    setBusy(e.currentTarget, true);
    try {
      await api(t?.id ? `templates/${t.id}` : "templates", { method: t?.id ? "PUT" : "POST", body });
      toast("Template saved");
      await toolTemplates(panel, zones);
    } catch (error) { toast(error.message, true); setBusy(e.currentTarget, false); }
  };
}

const PLAN_LABEL = { new: "New", exists: "Already there", conflict: "Conflict" };

function templateApply(panel, zones, t) {
  const selected = new Set();
  panel.innerHTML = `
    <h2 class="section-title" id="tpl-title" tabindex="-1">Apply ${esc(t.name)}</h2>
    <form class="card pad form flush" id="apply-form" autocomplete="off">
      ${t.uses_sub ? `<label class="field"><span>Subdomain for {sub}</span><input name="sub" required pattern="[A-Za-z0-9_\\-]+(\\.[A-Za-z0-9_\\-]+)*" placeholder="shop" autocapitalize="off" spellcheck="false"></label>` : ""}
      <div id="apply-zones"></div>
      <div class="two"><button type="button" class="btn" id="apply-back">Back</button><button class="btn primary">Preview</button></div>
    </form>
    <div id="plan"></div>`;
  $("#tpl-title").focus();
  zonePicker($("#apply-zones"), zones, selected, { legend: "Apply to" });
  $("#apply-back").onclick = () => toolTemplates(panel, zones);
  const form = $("#apply-form");
  form.onsubmit = async e => {
    e.preventDefault();
    if (!selected.size) return toast("Pick at least one domain", true);
    const sub = form.sub?.value.trim() || "";
    const button = form.querySelector(".primary");
    setBusy(button, true);
    try {
      const plans = await api(`templates/${t.id}/preview`, { method: "POST", body: { zone_ids: [...selected], sub } });
      drawPlan(plans, sub);
    } catch (error) { toast(error.message, true); }
    finally { setBusy(button, false); }
  };
  const drawPlan = (plans, sub) => {
    const box = $("#plan");
    const counts = { new: 0, exists: 0, conflict: 0 };
    plans.forEach(p => p.items.forEach(i => counts[i.status]++));
    box.innerHTML = `<h2 class="section-title" id="plan-title" tabindex="-1">Preview</h2>
      <p class="hint" role="status">${counts.new} new, ${counts.exists} already there, ${counts.conflict} conflict${counts.conflict === 1 ? "" : "s"}. Conflicts are left out unless you tick them.</p>
      ${plans.map(p => `<h3 class="plan-zone">${esc(p.zone_name)}</h3>
        ${p.error ? `<p class="hint" role="alert">${esc(p.error)}</p>` : `<ul class="card list preview-list">${p.items.map(i => `
          <li><label class="pick-row">
            <input type="checkbox" data-zone="${p.zone_id}" data-i="${i.index}" ${i.status === "new" ? "checked" : ""} ${i.status === "exists" ? "disabled" : ""}>
            <span><small><span class="badge ${i.status === "new" ? "good" : i.status === "conflict" ? "bad" : ""}">${PLAN_LABEL[i.status]}</span> ${esc(i.record.type)}</small>
              <b>${esc(i.record.name)}</b><span class="diff"><ins><span class="visually-hidden">Adds: </span>${esc(i.record.priority != null ? `${i.record.priority} ` : "")}${esc(i.record.content)}</ins>
              ${i.status === "conflict" ? i.conflicts.map(c => `<del><span class="visually-hidden">Existing: </span>${esc(c.type)} ${esc(c.content)}</del>`).join("") : ""}</span></span>
          </label></li>`).join("")}</ul>`}`).join("")}
      <div class="actions flush-x"><button class="btn primary" id="plan-go"></button></div>`;
    $("#plan-title").focus();
    const applyBtn = $("#plan-go");
    const picks = () => [...box.querySelectorAll("input:checked")].map(x => ({ zone_id: x.dataset.zone, index: +x.dataset.i }));
    const label = () => { const n = picks().length; applyBtn.textContent = `Add ${n} record${n === 1 ? "" : "s"}`; applyBtn.disabled = !n; };
    box.onchange = label; label();
    applyBtn.onclick = async () => {
      const chosen = picks();
      if (!confirm(`Add ${chosen.length} record${chosen.length === 1 ? "" : "s"} from ${t.name}?`)) return;
      setBusy(applyBtn, true);
      try {
        const result = await api(`templates/${t.id}/apply`, { method: "POST", body: { picks: chosen, sub } });
        state.dns = {};
        resultsSheet(`Applied ${t.name}`, result, () => form.requestSubmit());
      } catch (error) { toast(error.message, true); setBusy(applyBtn, false); }
    };
  };
}

// From the DNS tab: turn selected records into a template with names relative to the zone.
function saveAsTemplate(z, records) {
  const rel = name => shortName(name, z.name);
  const domainOut = text => text.split(z.name).join("{domain}");
  const draft = records.map(r => ({
    type: r.type, name: rel(r.name), content: domainOut(r.content.replace(/^"(.*)"$/s, "$1")), ttl: r.ttl,
    ...(PROXIABLE.has(r.type) && { proxied: r.proxied }), ...(r.priority != null && { priority: r.priority }),
  }));
  state.templateEdit = { name: "", description: `From ${z.name}`, records: draft };
  go("#/tools/templates");
}

// ---------- sheet + toast ----------

const sheet = $("#sheet"), backdrop = $("#backdrop");
// Keep Tab inside an open sheet.
sheet.addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  const items = [...sheet.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) return;
  const first = items[0], last = items.at(-1);
  if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});


// Keep writes independent from route cancellation. A late response must never
// close a different editor or render a previous zone over the current one.
async function submitSheet(button, write, update) {
  if (button.disabled) return;
  const { signal } = pageRequest;
  const buttons = [...sheet.querySelectorAll("button:enabled")];
  buttons.forEach(b => { b.disabled = true; });
  setBusy(button, true);
  try {
    const message = await write();
    if (sheet.contains(button)) closeSheet();
    toast(message);
    if (!signal.aborted) await update();
  } catch (error) {
    toast(error.message, true);
    setBusy(button, false);
    buttons.forEach(b => { b.disabled = false; });
  }
}

let sheetTimer, sheetFrame, previousFocus, onSheetClose;
function openSheet(html) {
  openedSheet = null;
  clearTimeout(sheetTimer);
  cancelAnimationFrame(sheetFrame);
  if (!sheet.contains(document.activeElement)) previousFocus = document.activeElement;
  onSheetClose = null;
  sheet.innerHTML = `<div class="grab" aria-hidden="true"></div>
    <button class="icon-btn sheet-close" type="button" aria-label="Close">${ICONS.close}</button>${html}`;
  const heading = $("h2", sheet);
  if (heading) {
    heading.id ||= "sheet-title";
    sheet.setAttribute("aria-labelledby", heading.id);
    sheet.removeAttribute("aria-label");
  } else {
    sheet.removeAttribute("aria-labelledby");
    sheet.setAttribute("aria-label", "Details");
  }
  $(".sheet-close", sheet).onclick = closeSheet;
  setBackgroundInert(true);
  sheet.hidden = backdrop.hidden = false;
  sheet.scrollTop = 0;
  placeSheet();
  sheet.tabIndex = -1;
  sheet.focus({ preventScroll: true });
  const open = () => {
    sheet.classList.add("open");
    backdrop.classList.add("open");
  };
  if (reducedMotion.matches) open();
  else sheetFrame = requestAnimationFrame(() => { sheetFrame = requestAnimationFrame(open); });
}

// While a sheet is open, everything behind it is inert: not focusable, not read out.
let madeInert = [];
function setBackgroundInert(on) {
  if (on) {
    if (madeInert.length) return;
    madeInert = [...document.body.children].filter(el => el !== sheet && el !== backdrop && !el.matches("#toast, .live, script, dialog") && !el.inert);
    for (const el of madeInert) el.inert = true;
  } else {
    for (const el of madeInert) el.inert = false;
    madeInert = [];
  }
}

function closeSheet(dragged = false) {
  if (sheet.hidden) return;
  openedSheet = null;
  cancelAnimationFrame(sheetFrame);
  clearTimeout(sheetTimer);
  sheet.classList.remove("open");
  backdrop.classList.remove("open");
  resetDrag();
  setBackgroundInert(false);
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  previousFocus = null;
  const after = onSheetClose;
  onSheetClose = null;
  after?.();
  const hide = () => {
    sheet.hidden = backdrop.hidden = true;
    sheetY.set(0);
    backdrop.style.opacity = "";
  };
  if (reducedMotion.matches || dragged === true) hide();
  else sheetTimer = setTimeout(hide, 320);
}
backdrop.onclick = closeSheet;
addEventListener("keydown", e => {
  if (e.key === "Escape" && !sheet.hidden) { e.preventDefault(); closeSheet(); return; }
  const fake = e.target.closest?.('[role="button"]:not(button)');
  if (fake && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); fake.click(); }
});
$("#skip").onclick = () => { view.focus(); view.scrollIntoView(); };

// ---------- sheet gestures ----------
// Tall sheets open at a medium height, easier to reach one-handed. Swipe the content up to
// expand, down to collapse, and down again to close; short sheets close on a swipe down.
// Content scrolls as usual once expanded: the sheet only takes a swipe when the content is at
// its top, or while the sheet is collapsed. Wide screens show a centered dialog instead.
const wideScreen = matchMedia("(min-width: 700px)");
const MEDIUM_SHARE = 0.6;  // how much of the screen a collapsed sheet covers
let sheetDetent = "full";  // "medium" | "full"
let gesture = null;
const sheetY = createSpring(0, (y) => {
  sheet.style.translate = Math.abs(y) < 0.5 ? "" : `0 ${y}px`;
  // Fade the backdrop as the sheet is pulled below its lowest resting point.
  const lowest = mediumOffset(), h = sheet.offsetHeight;
  const gone = h > lowest ? Math.min(1, Math.max(0, (y - lowest) / (h - lowest))) : 0;
  backdrop.style.opacity = gone ? String(1 - gone) : "";
}, { response: 0.42, dampingRatio: 1 });

function mediumOffset() {
  if (wideScreen.matches) return 0;
  const hidden = sheet.offsetHeight - innerHeight * MEDIUM_SHARE;
  return hidden > 80 ? hidden : 0;  // not worth a collapsed state for a few pixels
}
function setDetent(detent) {
  sheetDetent = detent;
  sheet.dataset.detent = detent;
}
function placeSheet() {
  sheetY.stop();
  setDetent(mediumOffset() ? "medium" : "full");
  sheetY.set(sheetDetent === "medium" ? mediumOffset() : 0);
}
function expandSheet() {
  if (sheetDetent !== "medium") return;
  setDetent("full");
  sheetY.to(0);
}
function resetDrag() {
  gesture = null;
  sheetY.stop();
}

// Keep a collapsed sheet's visible height when its content changes (loading → loaded).
new ResizeObserver(() => {
  if (sheet.hidden || gesture) return;
  if (sheetDetent !== "medium") return;
  const offset = mediumOffset();
  if (!offset) setDetent("full");
  sheetY.to(offset);
}).observe(sheet);
wideScreen.addEventListener("change", () => { if (!sheet.hidden) placeSheet(); });

// Keyboard and screen reader users reach everything: focus inside a collapsed sheet expands it
// when the focused control is a text field or sits below the visible part.
sheet.addEventListener("focusin", (e) => {
  if (sheetDetent !== "medium" || e.target === sheet) return;
  if (e.target.matches("input, textarea, select") || e.target.getBoundingClientRect().bottom > innerHeight - 8) expandSheet();
});

function innerScroller(target, dy) {
  for (let el = target; el && el !== sheet; el = el.parentElement) {
    if (el.matches?.('input[type="range"]')) return true;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const overflow = getComputedStyle(el).overflowY;
    if (overflow !== "auto" && overflow !== "scroll" && el.tagName !== "TEXTAREA") continue;
    if (dy < 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
  }
  return false;
}
function wantsDrag(dy, dx, target) {
  if (Math.abs(dx) > Math.abs(dy) || innerScroller(target, dy)) return false;
  // Up: expand a collapsed sheet, or rubber-band one whose content has nothing to scroll.
  if (dy < 0) return sheetDetent === "medium" || sheet.scrollHeight <= sheet.clientHeight + 1;
  return sheet.scrollTop <= 0;
}
function dragTo(y) {
  const raw = gesture.base + (y - gesture.start);
  sheetY.set(rubberBanded(raw, 0, Infinity, sheet.offsetHeight));  // past fully open, it gives
  gesture.samples.push({ y, t: performance.now() });
  if (gesture.samples.length > 8) gesture.samples.shift();
}
function release() {
  const velocity = velocityOf(gesture.samples);
  gesture = null;
  const y = sheetY.value, h = sheet.offsetHeight, medium = mediumOffset();
  const projected = y + velocity * 0.2;  // where the flick would carry it
  const stops = [0, ...(medium ? [medium] : []), h];
  const target = stops.reduce((best, stop) => Math.abs(stop - projected) < Math.abs(best - projected) ? stop : best);
  if (target === h) {
    sheetY.to(h + 24, velocity, () => closeSheet(true));
    return;
  }
  setDetent(target === 0 ? "full" : "medium");
  sheetY.to(target, velocity);
}

sheet.addEventListener("touchstart", (e) => {
  if (wideScreen.matches || e.touches.length !== 1 || !sheet.classList.contains("open")) { gesture = null; return; }
  const t = e.touches[0];
  const onHandle = !!e.target.closest(".grab");
  gesture = { x: t.clientX, start: t.clientY, base: sheetY.value, mode: onHandle ? "drag" : null, samples: [], target: e.target };
  if (onHandle) sheetY.stop();
}, { passive: true });
sheet.addEventListener("touchmove", (e) => {
  if (!gesture || e.touches.length !== 1) return;
  const t = e.touches[0];
  if (!gesture.mode) {
    const dy = t.clientY - gesture.start, dx = t.clientX - gesture.x;
    if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
    gesture.mode = e.cancelable && wantsDrag(dy, dx, gesture.target) ? "drag" : "scroll";
    if (gesture.mode === "drag") {
      sheetY.stop();
      gesture.start = t.clientY;
      gesture.base = sheetY.value;
    }
  }
  if (gesture.mode !== "drag") return;
  if (e.cancelable) e.preventDefault();
  dragTo(t.clientY);
}, { passive: false });
const endTouch = () => {
  if (gesture?.mode === "drag") release();
  gesture = null;
};
sheet.addEventListener("touchend", endTouch);
sheet.addEventListener("touchcancel", endTouch);

// Mouse and pen: drag by the handle.
sheet.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch" || wideScreen.matches || !e.target.closest(".grab") || !e.isPrimary || e.button !== 0) return;
  sheet.setPointerCapture(e.pointerId);
  sheetY.stop();
  gesture = { id: e.pointerId, start: e.clientY, base: sheetY.value, mode: "drag", samples: [] };
});
sheet.addEventListener("pointermove", (e) => {
  if (gesture?.id === e.pointerId) dragTo(e.clientY);
});
const endPointer = (e) => {
  if (gesture?.id === e.pointerId) release();
};
sheet.addEventListener("pointerup", endPointer);
sheet.addEventListener("lostpointercapture", endPointer);

let toastTimer, toastHide;
// Screen reader announcements. Errors interrupt; everything else waits its turn.
function announce(msg, urgent = false) {
  const region = $(urgent ? "#sr-alert" : "#sr-status");
  region.textContent = "";
  setTimeout(() => { region.textContent = msg; }, 50);
}

function toast(msg, error = false) {
  const t = $("#toast");
  clearTimeout(toastTimer);
  clearTimeout(toastHide);
  t.textContent = msg;
  t.classList.toggle("error", error);
  announce(msg, error);
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add("show"));
  toastTimer = setTimeout(() => {
    t.classList.remove("show");
    toastHide = setTimeout(() => (t.hidden = true), reducedMotion.matches ? 0 : 240);
  }, error ? 4500 : 2200);
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {});
render().then(restoreUi);

function editableRule(rule) {
  return ["block", "managed_challenge"].includes(rule.action) && !rule.action_parameters;
}

async function loadFirewall(z, container) {
  if (!container.isConnected) return;
  container.setAttribute("aria-busy", "true");
  let rules;
  try {
    rules = await api(`zones/${z.id}/firewall`);
  } catch (err) {
    if (err.name === "AbortError") return;
    container.innerHTML = err.code === "missing_permission" ? missingPermission(err.permission, "Custom WAF rules")
      : `<div class="card notice" role="alert">Couldn't load custom rules: ${esc(err.message)}</div>`;
    return;
  } finally { container.removeAttribute("aria-busy"); }
  if (!container.isConnected) return;
  container.innerHTML = `<ul class="card list">${rules.map((r, i) => {
    const active = r.enabled !== false;
    const action = r.action.replaceAll("_", " ");
    return `<li><button class="row waf-rule" data-rule="${i}">
      <span class="waf-summary">
        <b>${esc(r.description || r.expression)}</b>
        <span class="waf-meta"><span class="badge ${active ? "good" : ""}">${active ? "On" : "Off"}</span>
          ${esc(action[0].toUpperCase() + action.slice(1))}${editableRule(r) ? "" : " · Read only"}
        </span>
      </span>${ICONS.chev}</button></li>`;
  }).join("") || '<li class="empty">No custom rules yet</li>'}</ul>
    <button class="btn block waf-add" data-rule="new">Add custom rule</button>`;
  reveal(container);
  container.onclick = e => {
    const button = e.target.closest("[data-rule]");
    if (button) firewallSheet(z, container, rules[button.dataset.rule]);
  };
}

function firewallSheet(z, container, rule) {
  if (rule && !editableRule(rule)) {
    openSheet(`<h2>Custom rule</h2><div class="form waf-detail">
      <b>${esc(rule.description || rule.action)}</b>
      <label class="field"><span>Cloudflare expression · Read only</span>
        <textarea readonly spellcheck="false">${esc(rule.expression)}</textarea></label>
      <button class="btn" id="waf-close">Done</button></div>`);
    $("#waf-close").onclick = closeSheet;
    return;
  }
  openSheet(`<h2>${rule ? "Edit" : "Add"} custom rule</h2>
    <form class="form waf-detail" id="waf-form">
      <label class="field"><span>Name</span><textarea name="description" rows="2" required></textarea></label>
      <details class="condition">
        <summary>Build a condition</summary>
        <div class="condition-fields">
          <label class="field"><span>Match</span><select id="match-kind">
            <option value="prefix">Path starts with</option>
            <option value="path">Path equals</option>
            <option value="host">Hostname equals</option>
            <option value="agent">User agent contains</option>
            <option value="country">Country code equals</option>
            <option value="ip">Source IP equals</option>
            <option value="regex">Path matches regex</option>
          </select></label>
          <label class="field"><span>Value</span><input id="match-value" placeholder="/admin/" autocapitalize="off" spellcheck="false"></label>
          <div class="two">
            <select id="join" aria-label="Combine with existing expression"><option value="and">AND</option><option value="or">OR</option></select>
            <button type="button" class="btn" id="append">Insert</button>
          </div>
        </div>
      </details>
      <label class="field"><span>Cloudflare expression</span>
        <textarea name="expression" required maxlength="4096" autocapitalize="off" spellcheck="false" placeholder='starts_with(http.request.uri.path, "/admin/")'></textarea></label>
      <button class="btn" type="button" id="copy-rule">Copy expression</button>
      <details class="hint"><summary>Regex example · Business or Enterprise</summary>
        <code>http.request.uri.path matches r"^/admin(/|$)"</code></details>
      <label class="field"><span>Action</span><select name="action"><option value="managed_challenge">Managed Challenge</option><option value="block">Block</option></select></label>
      <label><input type="checkbox" name="enabled"> Enable immediately</label>
      <button class="btn primary">Save rule</button>
    </form>`);
  const form = $("#waf-form");
  const fields = form.elements;
  if (rule) {
    for (const key of ["description", "expression", "action"]) fields[key].value = rule[key] || "";
    fields.enabled.checked = rule.enabled !== false;
  }
  bindConditionBuilder(fields.expression, z.name);
  $("#copy-rule").onclick = () => copyText(fields.expression.value);
  form.onsubmit = async e => {
    e.preventDefault();
    if ($("#match-value").value.trim()) {
      $(".condition").open = true;
      $("#match-value").focus();
      return toast("Insert or clear the pending condition first", true);
    }
    const body = { ...Object.fromEntries(new FormData(form)), enabled: fields.enabled.checked, id: rule?.id };
    if (body.enabled && !confirm(`Apply ${body.action.replaceAll("_", " ")} to matching requests on ${z.name} now?`)) return;
    await submitSheet($(".primary", form), async () => {
      await api(`zones/${z.id}/firewall`, { method: "POST", body });
      return "Rule saved";
    }, () => loadFirewall(z, container));
  };
}

async function copyText(value) {
  if (!value) return toast("Nothing to copy", true);
  try {
    await navigator.clipboard.writeText(value);
    toast("Copied");
  } catch {
    toast("Clipboard unavailable. Select the text to copy it.", true);
  }
}

function buildCondition(kind, value) {
  const quoted = JSON.stringify(value);
  switch (kind) {
    case "prefix": return `starts_with(http.request.uri.path, ${quoted})`;
    case "path": return `http.request.uri.path eq ${quoted}`;
    case "host": return `http.host eq ${JSON.stringify(value.toLowerCase())}`;
    case "agent": return `lower(http.user_agent) contains ${JSON.stringify(value.toLowerCase())}`;
    case "country":
      if (!/^[a-z]{2}$/i.test(value)) throw new Error("Enter a two-letter country code");
      return `ip.src.country eq "${value.toUpperCase()}"`;
    case "ip":
      if (!/^[0-9a-f:.]+$/i.test(value) || !/[.:]/.test(value)) throw new Error("Enter one IPv4 or IPv6 address");
      return `ip.src eq ${value}`;
    case "regex": {
      let hashes = "";
      while (value.includes('"' + hashes)) hashes += "#";
      return `http.request.uri.path matches r${hashes}"${value}"${hashes}`;
    }
  }
}

function bindConditionBuilder(expression, host) {
  const kind = $("#match-kind"), input = $("#match-value"), join = $("#join");
  const examples = { prefix: "/admin/", path: "/login", host, agent: "ExampleBot", country: "NL", ip: "192.0.2.1", regex: "^/admin(/|$)" };
  kind.onchange = () => { input.placeholder = examples[kind.value]; };

  const sync = () => { join.disabled = !expression.value.trim(); };
  expression.oninput = sync;
  sync();
  $("#append").onclick = () => {
    const value = input.value.trim(), existing = expression.value.trim();
    if (!value) return input.focus();
    try {
      const condition = buildCondition(kind.value, value);
      const next = existing ? `(${existing}) ${join.value} (${condition})` : condition;
      if (next.length > expression.maxLength) return toast("Expression exceeds 4096 characters", true);
      expression.value = next;
      input.value = "";
      sync();
      expression.scrollTop = expression.scrollHeight;
    } catch (err) { toast(err.message, true); }
  };
  input.onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); $("#append").click(); }
  };
}
