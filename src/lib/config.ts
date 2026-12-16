export type AppMode = "local" | "telegram";

export type AppConfig = {
  mode: AppMode;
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

export function getConfig(): AppConfig {
  const env = process.env;
  const modeRaw = env.TASKMAP_MODE?.trim();
  const token = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const secret = env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  const webAppUrlRaw = env.TELEGRAM_WEBAPP_URL?.trim() ?? "";
  const webhookUrlRaw = env.TELEGRAM_WEBHOOK_URL?.trim() ?? "";
  const botUsername = (env.TELEGRAM_BOT_USERNAME?.trim() ?? "").replace(/^@/, "");
  const defaultTimezone = env.TELEGRAM_DEFAULT_TIMEZONE?.trim() || "Asia/Tehran";
  const testEnvironment = env.TELEGRAM_TEST_ENV === "1";

  const telegramVarsPresent = Boolean(token || secret || webAppUrlRaw || webhookUrlRaw);

  const base: AppConfig = {
    mode: "local",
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
        "Telegram variables are set but TASKMAP_MODE is missing; set TASKMAP_MODE=telegram or TASKMAP_MODE=local.";
      console.error(`[config] ${detail}`);
      return { ...base, error: "config_incomplete", errorDetail: detail };
    }
    return base;
  }

  if (modeRaw === "local") return base;

  if (modeRaw !== "telegram") {
    const detail = "TASKMAP_MODE must be local or telegram.";
    console.error(`[config] ${detail}`);
    return { ...base, error: "config_invalid", errorDetail: detail };
  }

  const errors: string[] = [];

  let botId = "";
  if (!token) {
    errors.push("TELEGRAM_BOT_TOKEN is missing");
  } else {
    const match = /^(\d+):[A-Za-z0-9_-]+$/.exec(token);
    if (!match) errors.push("TELEGRAM_BOT_TOKEN has an invalid format");
    else botId = match[1];
  }

  if (!secret) {
    errors.push("TELEGRAM_WEBHOOK_SECRET is missing");
  } else if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    errors.push("TELEGRAM_WEBHOOK_SECRET has invalid characters or length");
  }

  let webAppUrl = "";
  if (!webAppUrlRaw) {
    errors.push("TELEGRAM_WEBAPP_URL is missing");
  } else {
    const url = validUrl(webAppUrlRaw);
    if (!url) {
      errors.push("TELEGRAM_WEBAPP_URL is not a valid URL");
    } else if (url.protocol !== "https:" && !(testEnvironment && url.protocol === "http:")) {
      errors.push("TELEGRAM_WEBAPP_URL must be HTTPS");
    } else {
      webAppUrl = url.toString();
    }
  }

  if (webhookUrlRaw) {
    const hook = validUrl(webhookUrlRaw);
    if (!hook) {
      errors.push("TELEGRAM_WEBHOOK_URL is not a valid URL");
    } else if (hook.protocol !== "https:" && !(testEnvironment && hook.protocol === "http:")) {
      errors.push("TELEGRAM_WEBHOOK_URL must be HTTPS");
    }
  }

  const apiBaseRaw = (env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, "");
  const apiBaseUrl = validUrl(apiBaseRaw);
  if (!apiBaseUrl) {
    errors.push("TELEGRAM_API_BASE is not a valid URL");
  } else if (apiBaseUrl.protocol !== "https:" && !(testEnvironment && apiBaseUrl.protocol === "http:")) {
    errors.push("TELEGRAM_API_BASE must be HTTPS");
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
      mode: "telegram",
      testEnvironment,
      apiBase: apiBaseUrl && apiBaseUrl.protocol === "https:" ? apiBaseRaw : base.apiBase,
      webAppUrl,
      error: "config_incomplete",
      errorDetail: detail,
    };
  }

  return {
    ...base,
    mode: "telegram",
    testEnvironment,
    apiBase: apiBaseRaw,
    botToken: token,
    botKey: `${botId}:${testEnvironment ? "test" : "prod"}`,
    webhookSecret: secret,
    webAppUrl,
    initDataMaxAge,
  };
}

/** حالت تلگرام فقط وقتی پیکربندی کامل باشد؛ خطای پیکربندی هرگز به حالت محلی برنمی‌گردد. */
export function isTelegramMode() {
  const config = getConfig();
  return config.mode === "telegram" && !config.error;
}

export function isLocalMode() {
  const config = getConfig();
  return config.mode === "local" && !config.error;
}
