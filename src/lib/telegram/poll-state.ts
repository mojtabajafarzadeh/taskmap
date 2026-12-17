import { db } from "@/db/context";
import { telegramPollState } from "@/db/schema";
import { eq } from "drizzle-orm";
import { nowSql } from "@/lib/time";

const STATE_ID = 1;

export function getPollOffset(botKey: string): number {
  const row = db
    .select()
    .from(telegramPollState)
    .where(eq(telegramPollState.id, STATE_ID))
    .get();
  if (!row || row.botKey !== botKey) return 0;
  return Number.isSafeInteger(row.nextOffset) && row.nextOffset > 0 ? row.nextOffset : 0;
}

export function savePollOffset(botKey: string, nextOffset: number): void {
  if (!Number.isSafeInteger(nextOffset) || nextOffset < 0) return;
  const now = nowSql();
  db.insert(telegramPollState)
    .values({
      id: STATE_ID,
      botKey,
      nextOffset,
      lastUpdateAt: now,
      lastError: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: telegramPollState.id,
      set: {
        botKey,
        nextOffset,
        lastUpdateAt: now,
        lastError: null,
        updatedAt: now,
      },
    })
    .run();
}

export function savePollError(botKey: string, message: string): void {
  const error = message.replace(/\s+/g, " ").slice(0, 300);
  const existing = db
    .select()
    .from(telegramPollState)
    .where(eq(telegramPollState.id, STATE_ID))
    .get();
  if (existing && existing.botKey === botKey && existing.lastError === error) return;
  const now = nowSql();
  const nextOffset = existing && existing.botKey === botKey ? existing.nextOffset : 0;
  db.insert(telegramPollState)
    .values({
      id: STATE_ID,
      botKey,
      nextOffset,
      lastUpdateAt: existing && existing.botKey === botKey ? existing.lastUpdateAt : null,
      lastError: error,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: telegramPollState.id,
      set: {
        botKey,
        nextOffset,
        lastError: error,
        updatedAt: now,
      },
    })
    .run();
}
