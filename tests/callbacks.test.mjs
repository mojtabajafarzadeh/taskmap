import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cbAdd,
  cbAddCancel,
  cbAddType,
  cbAskDelete,
  cbCancelDelete,
  cbConfirmDelete,
  cbHelp,
  cbPageDate,
  cbPageToday,
  cbRefresh,
  cbSettings,
  cbStats,
  cbToggle,
  cbViewDate,
  cbViewToday,
  parseCallbackData,
} from "../src/lib/telegram/callbacks.ts";

test("revisioned callbacks round-trip and stay under 64 bytes", () => {
  const date = "2026-12-15";
  const big = 2 ** 48;
  const toggle = cbToggle(big, date, true, big, big);
  assert.ok(toggle.length <= 64);
  assert.deepEqual(parseCallbackData(toggle), {
    kind: "toggle",
    taskId: big,
    date,
    targetDone: true,
    eventVersion: big,
    viewEpoch: big,
  });

  const confirm = cbConfirmDelete(big, date, "all", big);
  assert.ok(confirm.length <= 64);
  assert.deepEqual(parseCallbackData(confirm), {
    kind: "confirmDelete",
    taskId: big,
    date,
    scope: "all",
    viewEpoch: big,
  });

  for (const [data, expected] of [
    [cbAskDelete(big, date, big), { kind: "askDelete", taskId: big, date, viewEpoch: big }],
    [cbCancelDelete(date, big), { kind: "cancelDelete", date, viewEpoch: big }],
    [cbViewDate(date, big), { kind: "view", mode: "fixed", date, viewEpoch: big }],
    [cbViewToday(big), { kind: "view", mode: "today", viewEpoch: big }],
    [cbPageDate(date, 12, big), { kind: "page", mode: "fixed", date, page: 12, viewEpoch: big }],
    [cbPageToday(3, big), { kind: "page", mode: "today", page: 3, viewEpoch: big }],
    [cbStats(big), { kind: "stats", viewEpoch: big }],
    [cbHelp(big), { kind: "help", viewEpoch: big }],
    [cbSettings(big), { kind: "settings", viewEpoch: big }],
    [cbRefresh(big), { kind: "refresh", viewEpoch: big }],
    [cbAdd(big), { kind: "add", viewEpoch: big }],
    [cbAddType("daily", big), { kind: "addType", taskType: "daily", viewEpoch: big }],
    [cbAddType("once", big), { kind: "addType", taskType: "once", viewEpoch: big }],
    [cbAddCancel(big), { kind: "addCancel", viewEpoch: big }],
  ]) {
    assert.ok(data.length <= 64);
    assert.deepEqual(parseCallbackData(data), expected);
  }
});

test("legacy and invalid callbacks never become data mutations", () => {
  for (const legacy of [
    "t:12:2026-12-15",
    "d:12:2026-12-15",
    "c:12:2026-12-15:all",
    "v:today",
    "v:2026-12-15",
    "x:2026-12-15",
    "s",
  ]) {
    assert.deepEqual(parseCallbackData(legacy), { kind: "legacy" });
  }
  for (const invalid of [
    "",
    "t:0:20261215:1:0:0",
    "t:1:20260230:1:0:0",
    "t:1:20261215:2:0:0",
    "t:1:20261215:1:0:9999999999999",
    "p:20261215:0",
    "c:1:20261215:x:0",
    "at:x:0",
    "a",
    "ac",
    "bad",
  ]) {
    assert.equal(parseCallbackData(invalid), null);
  }
});
