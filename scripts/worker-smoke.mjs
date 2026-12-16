// Smoke test API operations on a preview Worker with a dummy/test bot token.
// Usage: node --env-file=.dev.vars scripts/worker-smoke.mjs
import { createHmac } from "node:crypto";

const base = (process.env.TELEGRAM_WEBAPP_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) throw new Error("TELEGRAM_BOT_TOKEN is required");

function makeInitData() {
  const user = { id: 999000111, first_name: "Smoke" };
  const params = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: `smoke-${Date.now()}`,
    user: JSON.stringify(user),
  };
  const check = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...params, hash }).toString();
}

async function api(path, init = {}) {
  const res = await fetch(`${base}${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${JSON.stringify(body)}`);
  return body;
}

const session = await api("/api/telegram/session", {
  method: "POST",
  headers: { Authorization: `tma ${makeInitData()}` },
});
const auth = { Authorization: `Bearer ${session.token}` };
const today = session.today;
const created = await api("/api/tasks", {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/json", "Idempotency-Key": `smoke-${Date.now()}` },
  body: JSON.stringify({ title: "smoke task", type: "once", date: today }),
});
const task = created.task;
const listed = await api(`/api/tasks?date=${today}`, { headers: auth });
if (!listed.tasks.some((t) => t.id === task.id)) throw new Error("created task missing");
const ticked = await api(`/api/tasks/${task.id}`, {
  method: "PATCH",
  headers: { ...auth, "Content-Type": "application/json" },
  body: JSON.stringify({ date: today, done: true, version: task.version }),
});
if (!ticked.changed) throw new Error("tick did not change");
await api(`/api/tasks/${task.id}?date=${today}&scope=today`, { method: "DELETE", headers: auth });
await api("/api/stats?from=" + today + "&to=" + today, { headers: auth });
console.log("Worker smoke passed:", task.id, base);
