import "dotenv/config";

const apiBase = (process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, "");
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const webAppUrlRaw = process.env.TELEGRAM_WEBAPP_URL?.trim();
const webhookUrlRaw = process.env.TELEGRAM_WEBHOOK_URL?.trim();
const allowHttp = process.env.TELEGRAM_ALLOW_HTTP === "1";

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

if (!token) fail("TELEGRAM_BOT_TOKEN is required");
if (!secret) fail("TELEGRAM_WEBHOOK_SECRET is required");
if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  fail("TELEGRAM_WEBHOOK_SECRET must use only A-Z a-z 0-9 _ - (1-256 characters)");
}
if (!webAppUrlRaw) fail("TELEGRAM_WEBAPP_URL is required");

let webAppUrl;
try {
  webAppUrl = new URL(webAppUrlRaw);
} catch {
  fail("TELEGRAM_WEBAPP_URL is not a valid URL");
}
if (webAppUrl.protocol !== "https:" && !(allowHttp && webAppUrl.protocol === "http:")) {
  fail(
    "TELEGRAM_WEBAPP_URL must be an HTTPS URL (set TELEGRAM_ALLOW_HTTP=1 only for the Telegram test environment)",
  );
}

let webhookUrl;
try {
  webhookUrl = webhookUrlRaw
    ? new URL(webhookUrlRaw)
    : new URL("/api/telegram/webhook", webAppUrl);
} catch {
  fail("TELEGRAM_WEBHOOK_URL / TELEGRAM_WEBAPP_URL produced an invalid webhook URL");
}
if (webhookUrl.protocol !== "https:" && !(allowHttp && webhookUrl.protocol === "http:")) {
  fail(
    "The webhook URL must be HTTPS (set TELEGRAM_ALLOW_HTTP=1 only for the Telegram test environment)",
  );
}

async function call(method, params = {}) {
  const res = await fetch(`${apiBase}/bot${token}/${method}`, {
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

const me = await call("getMe");
console.log(`Bot: @${me.username ?? me.id}`);

await call("setWebhook", {
  url: webhookUrl.toString(),
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
  drop_pending_updates: process.argv.includes("--drop-pending"),
});
console.log(`Webhook set: ${webhookUrl.toString()}`);

await call("setMyCommands", {
  commands: [
    { command: "start", description: "نمایش داشبورد و شروع" },
    { command: "today", description: "تسک‌های امروز" },
    { command: "help", description: "راهنما" },
    { command: "settings", description: "تنظیمات" },
  ],
});

await call("setChatMenuButton", {
  menu_button: {
    type: "web_app",
    text: "باز کردن تسک‌مپ",
    web_app: { url: webAppUrl.toString() },
  },
});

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
});

console.log("\nNext steps in @BotFather:");
console.log("1. /mybots → your bot → Bot Settings → Configure Mini App → Enable Mini App.");
console.log(`2. Set the Mini App URL to: ${webAppUrl.toString()}`);
console.log(
  "3. Keep the Mini App on the same domain (Bot API 10.2+ restricts Mini App methods from other origins).",
);
if (!process.env.TELEGRAM_BOT_USERNAME) {
  console.log(
    `4. Optional: set TELEGRAM_BOT_USERNAME=${me.username ?? "your_bot"} so the browser gate can link to the bot.`,
  );
}
