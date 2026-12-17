import "dotenv/config";
import { readFileSync } from "node:fs";

const cfSetup = process.argv.includes("--cf");

function readWranglerVars() {
  try {
    const raw = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
    const parsed = JSON.parse(raw);
    return parsed.vars && typeof parsed.vars === "object" ? parsed.vars : {};
  } catch {
    return {};
  }
}

const cfVars = cfSetup ? readWranglerVars() : {};
function setting(name) {
  // For `telegram:setup:cf`, public values come from wrangler.jsonc only;
  // `.dev.vars` supplies the bot token and webhook secret.
  if (cfSetup) {
    const cfValue = cfVars[name];
    return typeof cfValue === "string" ? cfValue.trim() : "";
  }
  return process.env[name]?.trim() ?? "";
}

const apiBase = (process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, "");
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const webAppUrlRaw = setting("TELEGRAM_WEBAPP_URL");
const webhookUrlRaw = setting("TELEGRAM_WEBHOOK_URL");
const mode = setting("TASKMAP_MODE");
const vpsTransportRaw = process.env.TELEGRAM_VPS_TRANSPORT?.trim().toLowerCase() ?? "";
const testEnvironment = process.env.TELEGRAM_TEST_ENV === "1";
const expectedBotUsername = setting("TELEGRAM_BOT_USERNAME").replace(/^@/, "");

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

if (mode !== "telegram" && mode !== "vps") {
  fail("TASKMAP_MODE=telegram or TASKMAP_MODE=vps is required for setup");
}
if (cfSetup && mode === "vps") {
  fail("TASKMAP_MODE=vps is Node/VPS only; use TASKMAP_MODE=telegram for Cloudflare Workers");
}
let vpsTransport = "webhook";
if (mode === "vps") {
  if (!vpsTransportRaw || vpsTransportRaw === "polling") vpsTransport = "polling";
  else if (vpsTransportRaw === "webhook") vpsTransport = "webhook";
  else fail("TELEGRAM_VPS_TRANSPORT must be polling or webhook");
}
const usesWebhook = mode === "telegram" || vpsTransport === "webhook";

if (!token) fail("TELEGRAM_BOT_TOKEN is required");
if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) fail("TELEGRAM_BOT_TOKEN has an invalid format");
if (usesWebhook) {
  if (!secret) fail("TELEGRAM_WEBHOOK_SECRET is required for webhook transport");
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    fail("TELEGRAM_WEBHOOK_SECRET must use only A-Z a-z 0-9 _ - (1-256 characters)");
  }
}
// در حالت vps می‌توان بدون Mini App کار کرد: TELEGRAM_WEBAPP_URL خالی می‌ماند و
// دکمه/منوی web_app ساخته نمی‌شود. حالت telegram (Worker) همچنان به آن نیاز دارد.
if (!webAppUrlRaw && mode !== "vps") fail("TELEGRAM_WEBAPP_URL is required");

function isLoopbackHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost")
  );
}

function protocolAllowed(url) {
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

function parseHttpsUrl(raw, label) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`${label} is not a valid URL`);
  }
  if (!protocolAllowed(url) && !testEnvironment) {
    fail(
      `${label} must be HTTPS (HTTP is only allowed for localhost, or with TELEGRAM_TEST_ENV=1 for the Telegram test environment)`,
    );
  }
  return url;
}

const webAppUrl = webAppUrlRaw ? parseHttpsUrl(webAppUrlRaw, "TELEGRAM_WEBAPP_URL") : null;
const webhookUrl = usesWebhook
  ? webhookUrlRaw
    ? parseHttpsUrl(webhookUrlRaw, "TELEGRAM_WEBHOOK_URL")
    : webAppUrl
      ? new URL("/api/telegram/webhook", webAppUrl)
      : null
  : null;
if (usesWebhook && !webhookUrl) {
  fail("TELEGRAM_WEBHOOK_URL is required for webhook transport when TELEGRAM_WEBAPP_URL is empty");
}
// در حالت vps بدون Mini App، برای بررسی سلامت همان origin محلی سرور استفاده می‌شود.
const readyBase = webAppUrl ?? new URL(`http://127.0.0.1:${process.env.PORT ?? "3000"}`);
const readyUrl = new URL("/api/ready", readyBase);
const apiBaseUrl = parseHttpsUrl(apiBase, "TELEGRAM_API_BASE");
const apiBaseEndpoint = apiBaseUrl.toString().replace(/\/+$/, "");

async function call(method, params = {}) {
  const methodPath = testEnvironment ? `test/${method}` : method;
  const res = await fetch(`${apiBaseEndpoint}/bot${token}/${methodPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!data || data.ok !== true) {
    throw new Error(`${method}: ${data?.description ?? `HTTP ${res.status}`}`);
  }
  return data.result;
}

const readyRes = await fetch(readyUrl, { signal: AbortSignal.timeout(15000) });
const readyData = await readyRes.json().catch(() => null);
if (!readyRes.ok || !readyData?.ok) {
  const checks = readyData?.checks && typeof readyData.checks === "object" ? readyData.checks : null;
  const failed = checks ? Object.entries(checks).filter(([, value]) => !value).map(([key]) => key) : [];
  console.error("Readiness checks:", checks ? JSON.stringify(checks) : `HTTP ${readyRes.status}`);
  if (failed.includes("config")) {
    fail(
      `Configuration is not ready at ${readyUrl.toString()}; check TASKMAP_MODE, TELEGRAM_BOT_TOKEN and TELEGRAM_WEBAPP_URL in the running server's environment`,
    );
  }
  if (failed.includes("worker")) {
    fail(
      `The Telegram worker is not running at ${readyUrl.toString()}; the server must be started with TASKMAP_MODE=vps (and only one poller at a time)`,
    );
  }
  fail(
    `Server readiness failed at ${readyUrl.toString()} (HTTP ${readyRes.status}); failed checks: ${failed.join(", ") || "unknown"}`,
  );
}
console.log(`Server ready: ${readyUrl.toString()}`);
if (typeof readyData.pollingError === "string" && readyData.pollingError) {
  console.warn(`Warning: long polling reported an error: ${readyData.pollingError}`);
  if (testEnvironment) {
    console.warn(
      "TELEGRAM_TEST_ENV=1 sends every Bot API call to the Telegram test environment (/bot<token>/test/), which rejects a normal bot token. Set TELEGRAM_TEST_ENV=0 for a real bot and restart the server.",
    );
  }
}
if (process.env.TELEGRAM_TEST_ENV === "1") {
  console.warn(
    "Warning: TELEGRAM_TEST_ENV=1 is set; setup calls the Telegram test environment, so a normal bot token will fail with Unauthorized.",
  );
}

let me;
try {
  me = await call("getMe");
} catch (error) {
  if (testEnvironment) {
    fail(
      `${error instanceof Error ? error.message : String(error)} — TELEGRAM_TEST_ENV=1 sends every Bot API call to the Telegram test environment (/bot<token>/test/), which rejects a normal bot token. Set TELEGRAM_TEST_ENV=0 in .env and restart the server`,
    );
  }
  fail(error instanceof Error ? error.message : String(error));
}
const botUsername = me.username ?? "";
if (expectedBotUsername && botUsername && botUsername !== expectedBotUsername) {
  fail("TELEGRAM_BOT_USERNAME does not match getMe; check the bot token");
}
console.log(`Bot: @${botUsername || me.id}`);

if (usesWebhook) {
  await call("setWebhook", {
    url: webhookUrl.toString(),
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
    max_connections: 1,
    drop_pending_updates: process.argv.includes("--drop-pending"),
  });
  console.log(`Webhook set: ${webhookUrl.toString()}`);
} else {
  await call("deleteWebhook", {
    drop_pending_updates: process.argv.includes("--drop-pending"),
  });
  console.log("Webhook deleted; long polling is active.");
}

await call("setMyCommands", {
  commands: [
    { command: "start", description: "نمایش داشبورد و شروع" },
    { command: "today", description: "تسک‌های امروز" },
    { command: "help", description: "راهنما" },
    { command: "settings", description: "تنظیمات" },
  ],
});

if (webAppUrl) {
  await call("setChatMenuButton", {
    menu_button: {
      type: "web_app",
      text: "باز کردن تسک‌مپ",
      web_app: { url: webAppUrl.toString() },
    },
  });
} else {
  // بدون Mini App، منوی ربات به فهرست دستورها برمی‌گردد.
  await call("setChatMenuButton", { menu_button: { type: "commands" } });
}

await call("setMyShortDescription", {
  short_description: "تسک‌های روزانه با تقویم جلالی و نقشهٔ فعالیت",
});

await call("setMyDescription", {
  description:
    "تسک‌های روزانه‌ات را با دکمه‌های شیشه‌ای مدیریت کن: تیک زدن (تایید انجام)، حذف با تایید درجا، جابه‌جایی بین روزها و آمار. برای افزودن/ویرایش کامل و تقویم، Mini App را باز کن.",
});

const info = await call("getWebhookInfo");
console.log("Webhook info:", {
  url: info.url,
  pending_update_count: info.pending_update_count,
  last_error_message: info.last_error_message,
  allowed_updates: info.allowed_updates,
});
if (usesWebhook) {
  if (info.url !== webhookUrl.toString()) {
    console.warn("Warning: reported webhook URL differs from the configured webhook URL.");
  }
} else if (info.url) {
  console.warn(
    "Warning: webhook URL is still set; long polling cannot receive updates until it is removed.",
  );
}

if (mode === "vps") {
  console.log(
    webAppUrl
      ? `\nVPS mode (${vpsTransport}): keep the TaskMap Node server running behind the HTTPS reverse proxy at ${webAppUrl.toString()}.`
      : `\nVPS mode (${vpsTransport}) without Mini App: TELEGRAM_WEBAPP_URL is empty, so the bot runs on bot messages alone.`,
  );
  if (vpsTransport === "polling") {
    console.log("No public /api/telegram/webhook route is required; updates arrive via getUpdates.");
  }
}

if (webAppUrl) {
  console.log("\nNext steps in @BotFather:");
  console.log("1. /mybots → your bot → Bot Settings → Configure Mini App → Enable Mini App.");
  console.log(`2. Set the Mini App URL to: ${webAppUrl.toString()}`);
  console.log(
    "3. Keep the Mini App on the same domain (Bot API 10.2+ restricts Mini App methods from other origins).",
  );
} else {
  console.log(
    "\nNo Mini App configured. Set TELEGRAM_WEBAPP_URL later and rerun setup to enable the Mini App and its buttons.",
  );
}
if (!process.env.TELEGRAM_BOT_USERNAME) {
  console.log(
    `${webAppUrl ? "4" : "1"}. Optional: set TELEGRAM_BOT_USERNAME=${botUsername || "your_bot"} so the browser gate can link to the bot.`,
  );
}
