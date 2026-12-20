// Loaded before app.js in the demo build. Answers the app's api/… calls in the browser, so the
// real frontend runs unchanged with no server behind it.
import { handle, Raw } from "./api.js";
import { reset } from "./store.js";

const README = "https://github.com/soheab-com/cf-dash#readme";
const apiBase = new URL("api/", document.baseURI);

function apiPath(input) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, document.baseURI);
  if (url.origin !== apiBase.origin || !url.pathname.startsWith(apiBase.pathname)) return null;
  return { path: decodeURIComponent(url.pathname.slice(apiBase.pathname.length)), query: url.searchParams };
}

async function readBody(input, init) {
  const body = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined);
  if (body == null || body === "") return undefined;
  if (body instanceof FormData) return body;
  try { return JSON.parse(body); } catch { return undefined; }
}

function toResponse({ status, body }) {
  if (body instanceof Raw) {
    return new Response(body.text, {
      status,
      headers: { "Content-Type": body.type, "Content-Disposition": `attachment; filename="${body.filename}"` },
    });
  }
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const target = apiPath(input);
  if (!target) return realFetch(input, init);
  const method = (init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
  const answer = await handle(method, target.path, target.query, await readBody(input, init), init.signal);
  // Kept for demo/check.mjs, which fails on unexpected errors.
  (window.__demoCalls ||= []).push({ method, path: target.path, status: answer.status });
  return toResponse(answer);
};

// Export buttons are plain links with `download`; they'd go to the network, so answer them here.
document.addEventListener("click", async (e) => {
  const link = e.target.closest?.("a[href]");
  if (!link || e.defaultPrevented) return;
  const target = apiPath(link.href);
  if (!target) return;
  e.preventDefault();
  const answer = await handle("GET", target.path, target.query);
  if (answer.status !== 200 || !(answer.body instanceof Raw)) return;
  const url = URL.createObjectURL(new Blob([answer.body.text], { type: answer.body.type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: answer.body.filename, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}, true);

function banner() {
  const bar = document.createElement("aside");
  bar.className = "demo-banner";
  bar.setAttribute("aria-label", "Demo");
  bar.innerHTML = `<p><b>Demo</b> with sample data. Your changes stay in this browser.</p>
    <div class="demo-actions"><button type="button" class="demo-reset">Reset</button>
    <a href="${README}" target="_blank" rel="noopener">Host your own</a></div>`;
  bar.querySelector(".demo-reset").onclick = () => {
    if (!confirm("Reset the demo? Your changes are removed and the sample data comes back.")) return;
    reset();
    location.hash = "#/";
    location.reload();
  };
  const header = document.querySelector("header.top");
  if (header) header.before(bar);
  else document.body.prepend(bar);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", banner, { once: true });
else banner();
