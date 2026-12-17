import { test } from "node:test";
import assert from "node:assert/strict";
import { getConfig } from "../src/lib/config.ts";

const KEYS = [
  "TASKMAP_MODE",
  "TASKMAP_RUNTIME",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_WEBHOOK_SECRET",
  "TELEGRAM_WEBAPP_URL",
  "TELEGRAM_WEBHOOK_URL",
  "TELEGRAM_TEST_ENV",
  "TELEGRAM_INIT_DATA_MAX_AGE",
  "TELEGRAM_VPS_TRANSPORT",
];

function withEnv(values, fn) {
  const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, values);
  try {
    return fn();
  } finally {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

const FULL = {
  TASKMAP_MODE: "telegram",
  TELEGRAM_BOT_TOKEN: "123456:TEST_TOKEN_abcdefghijklmnopqrstuv",
  TELEGRAM_WEBHOOK_SECRET: "secret_123",
  TELEGRAM_WEBAPP_URL: "https://taskmap.example.com",
};

test("config: local default and explicit modes", () => {
  withEnv({}, () => {
    const config = getConfig();
    assert.equal(config.mode, "local");
    assert.equal(config.error, null);
  });
  withEnv({ TELEGRAM_BOT_TOKEN: FULL.TELEGRAM_BOT_TOKEN }, () => {
    assert.ok(getConfig().error, "Telegram vars without TASKMAP_MODE must fail");
  });
  withEnv({ TASKMAP_MODE: "local", TELEGRAM_BOT_TOKEN: FULL.TELEGRAM_BOT_TOKEN }, () => {
    const config = getConfig();
    assert.equal(config.mode, "local");
    assert.equal(config.error, null);
    assert.equal(config.transport, "none");
  });
});

test("config: Telegram mode requires token, secret, HTTPS URL and positive max age", () => {
  withEnv(FULL, () => {
    const config = getConfig();
    assert.equal(config.error, null);
    assert.equal(config.botKey, "123456:prod");
    assert.equal(config.initDataMaxAge, 300);
  });
  withEnv({ ...FULL, TELEGRAM_WEBHOOK_SECRET: "" }, () => {
    assert.ok(getConfig().error);
  });
  withEnv({ ...FULL, TELEGRAM_WEBAPP_URL: "http://taskmap.example.com" }, () => {
    assert.ok(getConfig().error, "HTTP must fail outside the test environment");
  });
  withEnv({ ...FULL, TELEGRAM_TEST_ENV: "1", TELEGRAM_WEBAPP_URL: "http://localhost:3000" }, () => {
    const config = getConfig();
    assert.equal(config.error, null);
    assert.equal(config.botKey, "123456:test");
  });
  withEnv({ ...FULL, TELEGRAM_INIT_DATA_MAX_AGE: "0" }, () => {
    assert.ok(getConfig().error, "0 (never expire) is not allowed");
  });
});

test("config: VPS mode uses polling by default and supports optional webhook", () => {
  const VPS = {
    TASKMAP_MODE: "vps",
    TELEGRAM_BOT_TOKEN: FULL.TELEGRAM_BOT_TOKEN,
    TELEGRAM_WEBAPP_URL: FULL.TELEGRAM_WEBAPP_URL,
  };
  withEnv(VPS, () => {
    const config = getConfig();
    assert.equal(config.error, null);
    assert.equal(config.mode, "vps");
    assert.equal(config.transport, "polling");
    assert.equal(config.botKey, "123456:prod");
  });
  withEnv({ ...VPS, TELEGRAM_WEBHOOK_SECRET: "ignored_in_polling" }, () => {
    const config = getConfig();
    assert.equal(config.error, null);
    assert.equal(config.transport, "polling");
  });
  withEnv(
    { ...VPS, TELEGRAM_VPS_TRANSPORT: "webhook", TELEGRAM_WEBHOOK_SECRET: "secret_123" },
    () => {
      const config = getConfig();
      assert.equal(config.error, null);
      assert.equal(config.transport, "webhook");
      assert.equal(config.webhookSecret, "secret_123");
    },
  );
  withEnv({ ...VPS, TELEGRAM_WEBAPP_URL: "" }, () => {
    const config = getConfig();
    assert.equal(config.error, null, "VPS mode works without a Mini App URL");
    assert.equal(config.webAppUrl, "");
    assert.equal(config.transport, "polling");
  });
  withEnv({ ...VPS, TELEGRAM_VPS_TRANSPORT: "webhook" }, () => {
    assert.ok(getConfig().error, "VPS webhook transport requires a secret");
  });
  withEnv({ ...VPS, TELEGRAM_VPS_TRANSPORT: "bad" }, () => {
    assert.ok(getConfig().error);
  });
  withEnv({ ...VPS, TELEGRAM_WEBAPP_URL: "http://taskmap.example.com" }, () => {
    assert.ok(getConfig().error, "HTTP Mini App URL must fail outside the test environment");
  });
  withEnv({ ...VPS, TELEGRAM_WEBAPP_URL: "http://localhost:3000" }, () => {
    const config = getConfig();
    assert.equal(config.error, null, "localhost Mini App URL is allowed for local development");
    assert.equal(config.botKey, "123456:prod");
    assert.equal(config.webAppUrl, "http://localhost:3000/");
  });
  withEnv({ ...VPS, TELEGRAM_TEST_ENV: "1", TELEGRAM_WEBAPP_URL: "http://localhost:3000" }, () => {
    const config = getConfig();
    assert.equal(config.error, null);
    assert.equal(config.botKey, "123456:test");
  });
  withEnv({ ...VPS, TELEGRAM_API_BASE: "http://127.0.0.1:8081" }, () => {
    const config = getConfig();
    assert.equal(config.error, null, "localhost Bot API base is allowed for local testing");
    assert.equal(config.apiBase, "http://127.0.0.1:8081");
  });
  withEnv({ ...VPS, TASKMAP_RUNTIME: "worker" }, () => {
    assert.ok(getConfig().error, "vps mode is Node/VPS only");
  });
});
