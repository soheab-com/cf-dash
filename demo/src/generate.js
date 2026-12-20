// Traffic and security events that look real, follow the clock, and stay the same across reloads.

const H = 3600e3, D = 24 * H;

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function random(seedText) {
  let a = hash(seedText);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

// Requests per hour at the busiest time of day, per zone.
const SCALE = {
  "sam-builds.example": 420, "pocketnotes.example": 1600, "lakehouse-photos.example": 90,
  "acme-bakery.example": 5200, "acme-status.example": 260,
};

function hourly(zoneName, hourStart) {
  const rand = random(`${zoneName}:h:${hourStart}`);
  const hourOfDay = new Date(hourStart).getUTCHours();
  const day = new Date(hourStart).getUTCDay();
  const daily = 0.35 + 0.65 * Math.max(0, Math.sin(((hourOfDay - 5) / 24) * 2 * Math.PI)) ** 1.4;
  const weekly = day === 0 || day === 6 ? 0.78 : 1;
  const requests = Math.round((SCALE[zoneName] || 300) * daily * weekly * (0.8 + rand() * 0.4));
  return metrics(requests, rand);
}

function metrics(requests, rand) {
  const cachedRequests = Math.round(requests * (0.55 + rand() * 0.2));
  const bytes = Math.round(requests * (28000 + rand() * 24000));
  return {
    requests, cachedRequests, bytes,
    cachedBytes: Math.round(bytes * (cachedRequests / Math.max(1, requests)) * 1.1),
    threats: Math.round(requests * (0.002 + rand() * 0.006)),
    pageViews: Math.round(requests * (0.22 + rand() * 0.1)),
    uniques: Math.round(requests * (0.06 + rand() * 0.04)),
  };
}

function group(date, m) {
  const { uniques, ...sum } = m;
  return { dimensions: { date }, sum, uniq: { uniques } };
}

function add(a, b) {
  for (const k of Object.keys(b)) a[k] = (a[k] || 0) + b[k];
  return a;
}

// The analytics route's answer: 24 hourly groups for days=1, otherwise one group per day since days-1 ago.
export function analytics(zoneName, days, now = Date.now()) {
  const thisHour = Math.floor(now / H) * H;
  if (days === 1) {
    const out = [];
    for (let i = 24; i >= 1; i--) out.push(group(iso(thisHour - i * H), hourly(zoneName, thisHour - i * H)));
    return out;
  }
  const today = Math.floor(now / D) * D;
  const out = [];
  for (let d = days - 1; d >= 0; d--) {
    const start = today - d * D;
    const total = {};
    for (let h = 0; h < 24; h++) {
      const at = start + h * H;
      if (at > thisHour) break;
      add(total, hourly(zoneName, at));
    }
    out.push(group(new Date(start).toISOString().slice(0, 10), total));
  }
  return out;
}

const VISITORS = [
  ["203.0.113.66", "NL", "64500", "EXAMPLE-HOSTING-AS", "python-requests/2.32.3"],
  ["198.51.100.23", "US", "64501", "BIGCLOUD-01", "Mozilla/5.0 (compatible; scanner/1.0)"],
  ["192.0.2.201", "CN", "64502", "CHINA-NET-EXAMPLE", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"],
  ["203.0.113.140", "RU", "64503", "RU-HOSTER-EXAMPLE", "curl/8.5.0"],
  ["2001:db8:beef::17", "DE", "64504", "DE-CLOUD-EXAMPLE", "Go-http-client/1.1"],
  ["198.51.100.88", "BR", "64505", "BR-TELECOM-EXAMPLE", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/118.0 Mobile Safari/537.36"],
  ["192.0.2.45", "IN", "64506", "IN-ISP-EXAMPLE", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"],
  ["203.0.113.9", "VN", "64507", "VN-DATACENTER", "zgrab/0.x"],
  ["198.51.100.150", "FR", "64512", "SCRAPER-NETWORK-EXAMPLE", "Mozilla/5.0 (compatible; AhrefsBot/7.0)"],
];
const PROBES = [
  ["/wp-login.php", "POST", ""], ["/xmlrpc.php", "POST", ""], ["/.env", "GET", ""], ["/admin", "GET", ""],
  ["/wp-admin/install.php", "GET", ""], ["/api/login", "POST", ""], ["/", "GET", "?s=%3Cscript%3E"],
  ["/phpmyadmin/", "GET", ""], ["/search", "GET", "?q=1%27%20OR%201%3D1"], ["/.git/config", "GET", ""],
];
const COLOS = ["AMS", "FRA", "LHR", "CDG", "IAD", "SJC", "SIN"];
const PER_HOUR = {
  "sam-builds.example": 2.2, "pocketnotes.example": 1.1, "lakehouse-photos.example": 0.5,
  "acme-bakery.example": 4.5, "acme-status.example": 0.25,
};

// Security events from the last 24 hours, newest first, at most 100.
export function events(zone, settings, customRules, accessRules, fightMode, now = Date.now()) {
  const host = zone.name;
  const thisHour = Math.floor(now / H) * H;
  const rate = PER_HOUR[host] ?? 1;
  const custom = customRules.filter(r => r.enabled);
  const blocked = accessRules.filter(r => r.mode !== "whitelist");
  const out = [];
  for (let h = 0; h <= 24; h++) {
    const start = thisHour - h * H;
    const rand = random(`${zone.id}:e:${start}`);
    const count = Math.floor(rate * (0.4 + rand() * 1.2) + rand());
    for (let i = 0; i < count; i++) {
      const at = start + Math.floor(rand() * H);
      if (at > now || at < now - D) continue;
      const [ip, country, asn, asName, ua] = pick(rand, VISITORS);
      const [path, method, query] = pick(rand, PROBES);
      const roll = rand();
      let source, action, ruleId = "", description = "";
      if (custom.length && roll < 0.45) {
        const rule = pick(rand, custom);
        source = "firewallCustom"; action = rule.action; ruleId = rule.id;
      } else if (blocked.length && roll < 0.6) {
        const rule = pick(rand, blocked);
        source = "ip"; action = rule.mode === "block" ? "block" : "managed_challenge"; ruleId = rule.id;
        description = `IP access rule: ${rule.configuration.value}`;
      } else if (roll < 0.75 && (settings.browser_check === "on")) {
        source = "bic"; action = "managed_challenge";
      } else if (roll < 0.85 && fightMode) {
        source = "botFight"; action = "managed_challenge";
      } else if (roll < 0.95) {
        source = "securitylevel"; action = rand() < 0.3 ? "challenge_solved" : "managed_challenge";
      } else {
        source = "firewallManaged"; action = "block"; description = "Generic XSS and SQL injection protection";
        ruleId = "5de7edfa648c4d6891dc3e7f84534ffa";
      }
      const status = action === "block" ? 403 : action.endsWith("_solved") ? 200 : 403;
      out.push({
        action, source, ruleId,
        clientCountryName: country, clientIP: ip,
        clientRequestHTTPHost: rand() < 0.2 && host !== "acme-status.example" ? `www.${host}` : host,
        clientRequestPath: path, clientRequestHTTPMethodName: method,
        datetime: iso(at),
        rayName: Array.from({ length: 16 }, () => "0123456789abcdef"[Math.floor(rand() * 16)]).join(""),
        userAgent: ua, clientAsn: asn, clientASNDescription: asName, clientRequestQuery: query,
        clientRequestScheme: "https", clientRequestHTTPProtocol: rand() < 0.6 ? "HTTP/2" : "HTTP/1.1",
        clientRefererHost: "", clientRefererPath: "", clientIPClass: rand() < 0.7 ? "noRecord" : "badHost",
        edgeColoName: pick(rand, COLOS), edgeResponseStatus: status, originResponseStatus: 0,
        description, rulesetId: "", kind: "firewall", rule_name: "",
      });
    }
  }
  out.sort((a, b) => (a.datetime < b.datetime ? 1 : -1));
  return out.slice(0, 100);
}
