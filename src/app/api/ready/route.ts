import { sqlite } from "@/db";
import { LATEST_MIGRATION_VERSION } from "@/db/migrations";
import { getConfig } from "@/lib/config";
import { sqlAfter } from "@/lib/time";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** آمادگی واقعی: DB، نسخهٔ مهاجرت، پیکربندی و ضربان worker؛ بدون تماس با Bot API. */
export async function GET() {
  const checks = { db: false, migrations: false, config: false, worker: false };
  const config = getConfig();
  checks.config =
    config.mode === "local" ? !config.error : config.mode === "telegram" && !config.error;

  try {
    sqlite.prepare("select 1").get();
    checks.db = true;
    const row = sqlite
      .prepare("SELECT MAX(version) AS version FROM schema_migrations")
      .get() as { version: number | null } | undefined;
    checks.migrations = (row?.version ?? 0) >= LATEST_MIGRATION_VERSION;
  } catch {
    checks.db = false;
    checks.migrations = false;
  }

  if (config.mode === "local") {
    checks.worker = true;
  } else if (config.mode === "telegram" && checks.db) {
    try {
      const row = sqlite
        .prepare("SELECT bot_key, last_heartbeat_at FROM worker_state WHERE id = 1")
        .get() as { bot_key: string; last_heartbeat_at: string } | undefined;
      checks.worker = Boolean(
        row &&
          row.bot_key === config.botKey &&
          row.last_heartbeat_at >= sqlAfter(-20),
      );
    } catch {
      checks.worker = false;
    }
  }

  const ok = checks.db && checks.migrations && checks.config && checks.worker;
  return Response.json(
    { ok, checks },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
