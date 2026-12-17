export type AppMode = "local" | "telegram" | "vps";
export type TelegramTransport = "none" | "polling" | "webhook";

export type AppConfig = {
  mode: AppMode;
  transport: TelegramTransport;
  testEnvironment: boolean;
  apiBase: string;
  botToken: string;
  botKey: string;
  webhookSecret: string;
  webAppUrl: string;
  botUsername: string;
  defaultTimezone: string;
  initDataMaxAge: number;
  error: string | null;
  errorDetail: string | null;
};

function validUrl(value: string) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** میزبان‌های لوکال: برای اجرای محلی روی همین دستگاه HTTP مجاز است (Mini App همچنان HTTPS می‌خواهد). */
export function isLoopbackHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost")
  );
}

function urlProtocolAllowed(url: URL) {
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

export function getConfig(): AppConfig {
  const env = process.env;
  const modeRaw = env.TASKMAP_MODE?.trim();
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const secret = env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  const webAppUrlRaw = env.TELEGRAM_WEBAPP_URL?.trim() ?? "";
  const webhookUrlRaw = env.TELEGRAM_WEBHOOK_URL?.trim() ?? "";
  const vpsTransportRaw = env.TELEGRAM_VPS_TRANSPORT?.trim().toLowerCase() ?? "";
  const botUsername = (env.TELEGRAM_BOT_USERNAME?.trim() ?? "").replace(/^@/, "");
  const defaultTimezone = env.TELEGRAM_DEFAULT_TIMEZONE?.trim() || "Asia/Tehran";
  const testEnvironment = env.TELEGRAM_TEST_ENV === "1";

  const telegramVarsPresent = Boolean(
    token || secret || webAppUrlRaw || webhookUrlRaw || vpsTransportRaw,
  );

  const base: AppConfig = {
    mode: "local",
    transport: "none",
    testEnvironment: false,
    apiBase: (env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, ""),
    botToken: "",
    botKey: "local",
    webhookSecret: "",
    webAppUrl: "",
    botUsername,
    defaultTimezone,
    initDataMaxAge: 300,
    error: null,
    errorDetail: null,
  };

  if (!modeRaw) {
    if (telegramVarsPresent) {
      const detail =
        "Telegram variables are set but TASKMAP_MODE is missing; set TASKMAP_MODE=local, TASKMAP_MODE=telegram or TASKMAP_MODE=vps.";
      console.error(`[config] ${detail}`);
      return { ...base, error: "config_incomplete", errorDetail: detail };
    }
    return base;
  }

  if (modeRaw === "local") return base;

  if (modeRaw !== "telegram" && modeRaw !== "vps") {
    const detail = "TASKMAP_MODE must be local, telegram or vps.";
    console.error(`[config] ${detail}`);
    return { ...base, error: "config_invalid", errorDetail: detail };
  }

  if (modeRaw === "vps" && env.TASKMAP_RUNTIME === "worker") {
    const detail =
      "TASKMAP_MODE=vps is Node/VPS only; use TASKMAP_MODE=telegram on Cloudflare Workers.";
    console.error(`[config] ${detail}`);
    return {
      ...base,
      mode: "vps",
      error: "config_invalid",
      errorDetail: detail,
    };
  }

  const isVps = modeRaw === "vps";
  const errors: string[] = [];
  let transport: TelegramTransport = "webhook";
  if (isVps) {
    if (!vpsTransportRaw || vpsTransportRaw === "polling") {
      transport = "polling";
    } else if (vpsTransportRaw === "webhook") {
      transport = "webhook";
    } else {
      errors.push("TELEGRAM_VPS_TRANSPORT must be polling or webhook");
      transport = "polling";
    }
  }
  const usesWebhook = transport === "webhook";

  let botId = "";
  if (!token) {
    errors.push("TELEGRAM_BOT_TOKEN is missing");
  } else {
    const match = /^(\d+):[A-Za-z0-9_-]+$/.exec(token);
    if (!match) errors.push("TELEGRAM_BOT_TOKEN has an invalid format");
    else botId = match[1];
  }

  if (usesWebhook) {
    if (!secret) {
      errors.push("TELEGRAM_WEBHOOK_SECRET is missing");
    } else if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
      errors.push("TELEGRAM_WEBHOOK_SECRET has invalid characters or length");
    }
  }

  let webAppUrl = "";
  if (!webAppUrlRaw) {
    // در حالت vps می‌توان ربات را بدون Mini App اجرا کرد؛ دکمه‌های web_app و منوی
    // مینی‌اپ در نبود این مقدار ساخته نمی‌شوند. حالت telegram (Worker) همچنان آن را لازم دارد.
    if (!isVps) errors.push("TELEGRAM_WEBAPP_URL is missing");
  } else {
    const url = validUrl(webAppUrlRaw);
    if (!url) {
      errors.push("TELEGRAM_WEBAPP_URL is not a valid URL");
    } else if (!urlProtocolAllowed(url) && !testEnvironment) {
      errors.push("TELEGRAM_WEBAPP_URL must be HTTPS (HTTP is only allowed on localhost or with TELEGRAM_TEST_ENV=1)");
    } else {
      webAppUrl = url.toString();
    }
  }

  if (usesWebhook && webhookUrlRaw) {
    const hook = validUrl(webhookUrlRaw);
    if (!hook) {
      errors.push("TELEGRAM_WEBHOOK_URL is not a valid URL");
    } else if (!urlProtocolAllowed(hook) && !testEnvironment) {
      errors.push("TELEGRAM_WEBHOOK_URL must be HTTPS");
    }
  } else if (usesWebhook && !webAppUrl) {
    // مسیر پیش‌فرض Webhook از TELEGRAM_WEBAPP_URL ساخته می‌شود؛ بدون آن باید صریح داده شود.
    errors.push("TELEGRAM_WEBHOOK_URL is required when TELEGRAM_WEBAPP_URL is empty");
  }

  const apiBaseRaw = (env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, "");
  const apiBaseUrl = validUrl(apiBaseRaw);
  if (!apiBaseUrl) {
    errors.push("TELEGRAM_API_BASE is not a valid URL");
  } else if (!urlProtocolAllowed(apiBaseUrl) && !testEnvironment) {
    errors.push("TELEGRAM_API_BASE must be HTTPS (HTTP is only allowed on localhost or with TELEGRAM_TEST_ENV=1)");
  }

  let initDataMaxAge = 300;
  const maxAgeRaw = env.TELEGRAM_INIT_DATA_MAX_AGE;
  if (maxAgeRaw !== undefined && maxAgeRaw !== "") {
    const n = Number(maxAgeRaw);
    if (!Number.isInteger(n) || n < 1 || n > 86400) {
      errors.push("TELEGRAM_INIT_DATA_MAX_AGE must be an integer between 1 and 86400");
    } else {
      initDataMaxAge = n;
    }
  }

  if (errors.length > 0) {
    const detail = errors.join("; ");
    console.error(`[config] Telegram mode is not ready: ${detail}`);
    return {
      ...base,
      mode: modeRaw,
      transport,
      testEnvironment,
      apiBase: apiBaseUrl ? apiBaseRaw : base.apiBase,
      webAppUrl,
      error: "config_incomplete",
      errorDetail: detail,
    };
  }

  return {
    ...base,
    mode: modeRaw,
    transport,
    testEnvironment,
    apiBase: apiBaseRaw,
    botToken: token,
    botKey: `${botId}:${testEnvironment ? "test" : "prod"}`,
    webhookSecret: usesWebhook ? secret : "",
    webAppUrl,
    initDataMaxAge,
  };
}

/** حالت تلگرام (Worker یا VPS) فقط وقتی پیکربندی کامل باشد؛ خطا هرگز به حالت محلی برنمی‌گردد. */
export function isTelegramMode() {
  const config = getConfig();
  return (config.mode === "telegram" || config.mode === "vps") && !config.error;
}

export function isVpsMode() {
  const config = getConfig();
  return config.mode === "vps" && !config.error;
}

export function isWebhookMode() {
  const config = getConfig();
  return (
    (config.mode === "telegram" || config.mode === "vps") &&
    config.transport === "webhook" &&
    !config.error
  );
}

export function isPollingMode() {
  const config = getConfig();
  return config.mode === "vps" && config.transport === "polling" && !config.error;
}

export function isLocalMode() {
  const config = getConfig();
  return config.mode === "local" && !config.error;
}
