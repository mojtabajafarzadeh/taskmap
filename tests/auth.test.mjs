import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { InitDataError, validateInitData } from "../src/lib/auth.ts";

const TOKEN = "5768337691:AAH5YkoiEuPk8-FZa32hStHTqXiLPtAEhx8";

function sign(fields, token) {
  const pairs = Object.entries(fields)
    .filter(([key]) => key !== "hash")
    .map(([key, value]) => `${key}=${value}`)
    .sort();
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  return createHmac("sha256", secret).update(pairs.join("\n")).digest("hex");
}

function makeInitData(fields, token) {
  const params = new URLSearchParams(fields);
  params.set("hash", sign(fields, token));
  return params.toString();
}

test("validates the official Telegram sample initData", () => {
  const raw =
    "query_id=AAHdF6IQAAAAAN0XohDhrOrc" +
    "&user=%7B%22id%22%3A279058397%2C%22first_name%22%3A%22Vladislav%22%2C%22last_name%22%3A%22Kibenko%22%2C%22username%22%3A%22vdkfrost%22%2C%22language_code%22%3A%22ru%22%2C%22is_premium%22%3Atrue%7D" +
    "&auth_date=1662771648" +
    "&hash=c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2";
  const data = validateInitData(raw, {
    botToken: TOKEN,
    maxAgeSeconds: 300,
    now: new Date((1662771648 + 10) * 1000),
  });
  assert.equal(data.user.id, 279058397);
  assert.equal(data.user.username, "vdkfrost");
  assert.equal(data.queryId, "AAHdF6IQAAAAAN0XohDhrOrc");
});

test("rejects tampered, expired, future, duplicate and unsigned initData", () => {
  const now = 1766000000;
  const baseFields = {
    auth_date: String(now),
    query_id: "abc",
    user: JSON.stringify({ id: 7, first_name: "Test" }),
  };
  const raw = makeInitData(baseFields, TOKEN);
  assert.equal(
    validateInitData(raw, { botToken: TOKEN, maxAgeSeconds: 300, now: new Date(now * 1000) }).user.id,
    7,
  );

  assert.throws(
    () => validateInitData(raw.replace("abc", "abd"), { botToken: TOKEN, now: new Date(now * 1000) }),
    InitDataError,
  );
  assert.throws(
    () => validateInitData(raw, { botToken: TOKEN, maxAgeSeconds: 60, now: new Date((now + 61) * 1000) }),
    InitDataError,
  );
  const future = makeInitData({ ...baseFields, auth_date: String(now + 61) }, TOKEN);
  assert.throws(
    () => validateInitData(future, { botToken: TOKEN, maxAgeSeconds: 300, now: new Date(now * 1000) }),
    InitDataError,
  );
  const duplicate = `${raw}&auth_date=${now}`;
  assert.throws(
    () => validateInitData(duplicate, { botToken: TOKEN, now: new Date(now * 1000) }),
    InitDataError,
  );
  assert.throws(
    () => validateInitData(`${raw.replace(/&hash=.*/, "")}`, { botToken: TOKEN, now: new Date(now * 1000) }),
    InitDataError,
  );
});
