// The demo's whole "backend" state, kept in this browser only.
import { seed } from "./data.js";

const KEY = "cf-dash-demo";
const VERSION = 1;

let current = null;

export function load() {
  if (current) return current;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && saved.version === VERSION && saved.zones) current = saved;
  } catch { /* unreadable: start over below */ }
  if (!current) {
    current = { version: VERSION, ...seed(new Date()) };
    save(current);
  }
  return current;
}

export function save(state = current) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch { /* storage full or blocked: the session still works, it just won't survive a reload */ }
}

export function reset() {
  current = null;
  localStorage.removeItem(KEY);
}

export function uid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
