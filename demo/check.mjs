// Needs Playwright: npm i -g playwright, or point NODE_PATH at a node_modules that has it.
// Opens the built demo in a browser and walks through it. Fails on console errors, failed demo API
// calls, error screens, and any request that leaves the page's origin.
//
//   python demo/build.py && node demo/check.mjs
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const DIST = fileURLToPath(new URL("./dist/", import.meta.url));
const PREFIX = "/cf-dash/demo/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain" };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === PREFIX.slice(0, -1)) { res.writeHead(308, { Location: PREFIX }).end(); return; }
  if (!url.pathname.startsWith(PREFIX)) { res.writeHead(404).end(); return; }
  let file = normalize(join(DIST, decodeURIComponent(url.pathname.slice(PREFIX.length))));
  if (!file.startsWith(DIST)) { res.writeHead(404).end(); return; }
  try { if ((await stat(file)).isDirectory()) file = join(file, "index.html"); } catch { /* 404 below */ }
  try {
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" }).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const base = origin + PREFIX;

const problems = [];
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
const page = await context.newPage();
let where = "start";
page.on("console", m => { if (m.type() === "error") problems.push(`${where}: console: ${m.text()}`); });
page.on("pageerror", e => problems.push(`${where}: page error: ${e.message}`));
page.on("request", r => { if (!r.url().startsWith(origin) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) problems.push(`${where}: left the origin: ${r.url()}`); });
page.on("response", r => { if (r.status() >= 400) problems.push(`${where}: ${r.status()} ${r.url()}`); });

const settle = () => page.waitForTimeout(1300);
async function visit(hash, label = hash) {
  where = label;
  await page.evaluate(h => { location.hash = h; }, hash);
  await settle();
  const retry = await page.$("#retry");
  if (retry) problems.push(`${where}: error screen: ${await page.textContent("main")}`);
  const toast = await page.$("#toast.error.show, #toast.error:not([hidden])");
  if (toast) problems.push(`${where}: error toast: ${await toast.textContent()}`);
  await drain();
}
async function drain() {
  const failed = await page.evaluate(() => {
    const calls = window.__demoCalls || [];
    window.__demoCalls = [];
    return calls.filter(c => c.status >= 400 && !c.expected);
  }).catch(() => []);
  for (const c of failed) problems.push(`${where}: API error ${c.status} ${c.method} ${c.path}`);
}
const api = (path, method = "GET", body) => page.evaluate(async ([path, method, body]) => {
  const r = await fetch("api/" + path, { method, headers: { "X-CF-Dash": "1", "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const out = { status: r.status, body: r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text() };
  window.__demoCalls.at(-1).expected = true; // the caller checks the answer
  return out;
}, [path, method, body]);
const expect = (ok, message) => { if (!ok) problems.push(`${where}: ${message}`); };

await page.goto(base);
await settle();
const zones = (await api("zones")).body.zones;
expect(zones.length === 5, `expected 5 sample domains, got ${zones.length}`);
expect(zones[0].pinned, "the pinned domain should come first");
expect(await page.isVisible(".demo-banner"), "the demo banner should show");

for (const theme of ["material", "glass", "classic"]) {
  await page.evaluate(t => localStorage.setItem("cf-dash.appearance", JSON.stringify({ theme: t })), theme);
  await drain();
  await page.reload();
  await settle();
  for (const z of zones.slice(0, theme === "material" ? 5 : 2)) {
    for (const tab of ["overview", "dns", "ssl", "caching", "redirects", "security"]) await visit(`#/zone/${z.id}/${tab}`, `${theme} ${z.name} ${tab}`);
  }
  for (const hash of ["#/", "#/tools/add", "#/tools/replace", "#/tools/templates", "#/tunnels", "#/audit", "#/status"]) await visit(hash, `${theme} ${hash}`);
}

// Security sub-tabs and sheets on the busiest domain.
const bakery = zones.find(z => z.name === "acme-bakery.example");
await visit(`#/zone/${bakery.id}/security`, "security tabs");
for (const button of await page.$$("[role=tab], .subtabs button, .seg-tabs button")) {
  if (!(await button.isVisible())) continue;
  await button.click();
  await page.waitForTimeout(600);
}
where = "settings dialog";
await page.click("#appearance");
await page.waitForTimeout(600);
await page.keyboard.press("Escape");

// The fake API, end to end.
where = "flows";
const sam = zones.find(z => z.name === "sam-builds.example");
const made = await api(`zones/${sam.id}/dns`, "POST", { type: "A", name: "check", content: "192.0.2.99", ttl: 1, proxied: true });
expect(made.status === 200 && made.body.name === "check.sam-builds.example", `create record: ${JSON.stringify(made)}`);
const dup = await api(`zones/${sam.id}/dns`, "POST", { type: "A", name: "check", content: "192.0.2.99", ttl: 1, proxied: true });
expect(dup.status === 400 && /identical/.test(dup.body.detail), `duplicate record should be refused: ${JSON.stringify(dup)}`);
const bad = await api(`zones/${sam.id}/dns`, "POST", { type: "A", name: "bad", content: "not-an-ip", ttl: 1 });
expect(bad.status === 400, "an A record with a bad IP should be refused");
const edited = await api(`zones/${sam.id}/dns/${made.body.id}`, "PATCH", { content: "192.0.2.100" });
expect(edited.body.content === "192.0.2.100", "edit record");
const bulk = await api(`zones/${sam.id}/dns/bulk`, "POST", { ids: [made.body.id], action: "proxy", proxied: false });
expect(bulk.body.succeeded === 1, `bulk proxy: ${JSON.stringify(bulk.body)}`);
const purge = await api(`zones/${sam.id}/purge`, "POST", { files: ["https://sam-builds.example/app.js"] });
expect(purge.status === 200, "purge by URL");
const badPurge = await api(`zones/${sam.id}/purge`, "POST", { files: ["nope"] });
expect(badPurge.status === 400 && /Not valid urls/.test(badPurge.body.detail), `purge validation: ${JSON.stringify(badPurge.body)}`);
const tpl = (await api("templates")).body.find(t => t.name === "Mailhost mail");
const preview = (await api(`templates/${tpl.id}/preview`, "POST", { zone_ids: [sam.id, zones.find(z => z.name === "pocketnotes.example").id] })).body;
expect(preview[0].items.every(i => i.status === "exists"), "sam-builds already has the Mailhost records");
expect(preview[1].items.some(i => i.status === "new"), "pocketnotes gets new records");
const picks = preview[1].items.filter(i => i.status === "new").map(i => ({ zone_id: preview[1].zone_id, index: i.index }));
const applied = (await api(`templates/${tpl.id}/apply`, "POST", { picks })).body;
expect(applied.succeeded === picks.length, `template apply: ${JSON.stringify(applied)}`);
const found = (await api("dns/find", "POST", { find: "route1.mx.mailhost.example", mode: "exact" })).body;
expect(found.matches.length >= 3, `find across domains: ${found.matches.length}`);
const rule = await api(`zones/${sam.id}/access-rules`, "POST", { mode: "block", value: "198.51.100.0/20" });
expect(rule.status === 400 && /\/16 or \/24/.test(rule.body.detail), "range sizes are checked");
const token = await api("connection/token", "POST", { token: "x".repeat(40) });
expect(token.status === 403 && /demo/.test(token.body.detail), "adding a token is refused in the demo");
const audit = (await api("audit?limit=5")).body;
expect(audit.items[0].detail.includes("Template Mailhost mail"), `audit log records changes: ${audit.items[0]?.detail}`);
const csv = await api("audit/export");
expect(typeof csv.body === "string" && csv.body.startsWith("time (UTC),zone"), "audit CSV");
const events = (await api(`zones/${bakery.id}/security-events`)).body;
expect(events.length > 20, `security events: ${events.length}`);
const day = (await api(`zones/${bakery.id}/analytics?days=1`)).body;
expect(day.length === 24 && day.every(g => g.sum.requests > 0), "hourly analytics");

// Downloads go through the fake, not the network.
where = "download";
await visit(`#/zone/${sam.id}/dns`, "dns export");
const exportLink = await page.$(`a[href="api/zones/${sam.id}/export"]`);
if (exportLink) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), exportLink.click()]);
  expect(download && download.suggestedFilename() === "sam-builds.example.zone.txt", "DNS export downloads a zone file");
} else problems.push("dns export: no export link found");

// Changes survive a reload, and Reset brings the sample data back.
where = "persistence";
await page.reload();
await settle();
const after = (await api(`zones/${sam.id}/dns`)).body;
expect(after.some(r => r.name === "check.sam-builds.example"), "a new record survives a reload");
page.once("dialog", d => d.accept());
await page.click(".demo-reset");
await page.waitForLoadState("load");
await settle();
const reset = (await api(`zones/${sam.id}/dns`)).body;
expect(!reset.some(r => r.name === "check.sam-builds.example"), "Reset removes the new record");

// Removing every connection shows the connect screen; adding a token there explains the demo.
where = "disconnect";
await api("connection", "DELETE");
await page.reload();
await settle();
expect(await page.isVisible("input[name=token]"), "connect screen after removing every connection");

await drain();
await browser.close();
server.close();

if (problems.length) {
  console.log([...new Set(problems)].join("\n"));
  console.log(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log("Demo check passed");
