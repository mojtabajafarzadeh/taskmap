import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { LATEST_MIGRATION_VERSION, migrate } from "../src/db/migrations.ts";
import { createNodeDriver } from "../src/db/node-driver.ts";

function tempDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "taskmap-test-"));
  const sqlite = new Database(path.join(dir, "tasks.db"));
  sqlite.pragma("foreign_keys = OFF");
  return {
    sqlite,
    driver: createNodeDriver(sqlite),
    close() {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("fresh database migrates to the latest version with a local user", () => {
  const db = tempDb();
  try {
    migrate(db.driver);
    const version = db.sqlite.prepare("SELECT MAX(version) AS v FROM schema_migrations").get();
    assert.equal(version.v, LATEST_MIGRATION_VERSION);
    const localUsers = db.sqlite.prepare("SELECT COUNT(*) AS c FROM users WHERE telegram_id IS NULL").get();
    assert.equal(localUsers.c, 1);
    for (const table of [
      "tasks",
      "task_completions",
      "task_exclusions",
      "task_events",
      "task_operations",
      "dashboard_messages",
      "telegram_inbox",
      "telegram_outbox",
      "telegram_sessions",
      "telegram_poll_state",
      "worker_state",
    ]) {
      const row = db.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table);
      assert.equal(row?.name, table, `missing table ${table}`);
    }
    const columns = db.sqlite.prepare("PRAGMA table_info(dashboard_messages)").all();
    assert.ok(columns.some((column) => column.name === "pending_data"));
    migrate(db.driver);
    const count = db.sqlite.prepare("SELECT COUNT(*) AS c FROM schema_migrations").get();
    assert.equal(count.c, LATEST_MIGRATION_VERSION);
    const users = db.sqlite.prepare("SELECT COUNT(*) AS c FROM users WHERE telegram_id IS NULL").get();
    assert.equal(users.c, 1);
  } finally {
    db.close();
  }
});

test("legacy database keeps tasks and migrates dashboard/dedup rows", () => {
  const db = tempDb();
  try {
    db.sqlite.exec(`
      CREATE TABLE tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'once',
        start_date TEXT NOT NULL,
        end_date TEXT,
        created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
      );
      CREATE TABLE task_completions (
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        PRIMARY KEY (task_id, date)
      );
      CREATE TABLE task_exclusions (
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        PRIMARY KEY (task_id, date)
      );
      CREATE TABLE dashboard_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        chat_id INTEGER NOT NULL,
        message_id INTEGER NOT NULL,
        selected_date TEXT NOT NULL,
        view TEXT NOT NULL DEFAULT 'day',
        updated_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP),
        UNIQUE (user_id, chat_id)
      );
      CREATE TABLE telegram_updates (
        update_id INTEGER PRIMARY KEY,
        created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP)
      );
      INSERT INTO tasks (id, title, type, start_date) VALUES (1, 'کهنه', 'once', '2026-12-15');
      INSERT INTO telegram_updates (update_id) VALUES (42);
      INSERT INTO dashboard_messages
        (id, user_id, chat_id, message_id, selected_date, view)
        VALUES (1, 1, 11, 77, '2026-12-15', 'stats');
    `);

    migrate(db.driver);

    const task = db.sqlite.prepare("SELECT * FROM tasks WHERE id = 1").get();
    assert.equal(task.title, "کهنه");
    assert.ok(Number.isInteger(task.user_id));
    const local = db.sqlite.prepare("SELECT id FROM users WHERE telegram_id IS NULL").get();
    assert.equal(task.user_id, local.id);

    const dashboard = db.sqlite.prepare("SELECT * FROM dashboard_messages WHERE id = 1").get();
    assert.equal(dashboard.message_id, 77);
    assert.equal(dashboard.date_mode, "fixed");
    assert.equal(dashboard.view, "stats");
    assert.equal(dashboard.page, 0);
    assert.equal(dashboard.view_epoch, 1);
    assert.equal(dashboard.confirm_data, null);

    const oldTable = db.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'telegram_updates'")
      .get();
    assert.equal(oldTable, undefined);
    const inbox = db.sqlite
      .prepare("SELECT * FROM telegram_inbox WHERE bot_key = 'legacy' AND update_id = 42")
      .get();
    assert.equal(inbox.status, "done");
    assert.equal(inbox.kind, "legacy");

    migrate(db.driver);
    const tasks = db.sqlite.prepare("SELECT COUNT(*) AS c FROM tasks").get();
    assert.equal(tasks.c, 1);
    const inboxes = db.sqlite.prepare("SELECT COUNT(*) AS c FROM telegram_inbox").get();
    assert.equal(inboxes.c, 1);
  } finally {
    db.close();
  }
});
