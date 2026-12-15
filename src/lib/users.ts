import { db } from "@/db";
import { users } from "@/db/schema";
import { asc, eq, isNull } from "drizzle-orm";
import { isValidTimeZone } from "./dates";

export type UserRow = typeof users.$inferSelect;
export type TaskSettings = { intensityMode: "per-day" | "fixed"; fixedMax: number };

export const DEFAULT_SETTINGS: TaskSettings = { intensityMode: "per-day", fixedMax: 4 };

export function parseSettings(raw: string | null | undefined): TaskSettings {
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    const intensityMode = obj.intensityMode === "fixed" ? "fixed" : "per-day";
    const n = Number(obj.fixedMax);
    const fixedMax = Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : DEFAULT_SETTINGS.fixedMax;
    return { intensityMode, fixedMax };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function serializeSettings(settings: TaskSettings) {
  return JSON.stringify({ intensityMode: settings.intensityMode, fixedMax: settings.fixedMax });
}

function getDefaultTimezone() {
  const tz = process.env.TELEGRAM_DEFAULT_TIMEZONE?.trim();
  return tz && isValidTimeZone(tz) ? tz : "Asia/Tehran";
}

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    timezone: user.timezone,
    settings: parseSettings(user.settings),
  };
}

export async function getUserById(userId: number): Promise<UserRow | null> {
  return db.select().from(users).where(eq(users.id, userId)).get() ?? null;
}

/** کاربر محلی (حالت بدون توکن ربات)؛ مهاجرت یک کاربر محلی می‌سازد. */
export async function getOrCreateLocalUser(): Promise<UserRow> {
  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(users)
      .where(isNull(users.telegramId))
      .orderBy(asc(users.id))
      .limit(1)
      .get();
    if (existing) return existing;
    const created = tx
      .insert(users)
      .values({
        timezone: getDefaultTimezone(),
        settings: serializeSettings(DEFAULT_SETTINGS),
        updatedAt: new Date().toISOString(),
      })
      .returning()
      .get();
    if (!created) throw new Error("failed to create local user");
    return created;
  });
}

/** ثبت خودکار کاربر تلگرام در اولین پیام/کلیک/باز شدن مینی‌اپ (عمومی و چندکاربره). */
export async function getOrCreateTelegramUser(profile: {
  id: number;
  chatId?: number | null;
  username?: string | null;
  firstName?: string | null;
}): Promise<UserRow> {
  const now = new Date().toISOString();
  const existing = db.select().from(users).where(eq(users.telegramId, profile.id)).get();
  if (existing) {
    const nextChatId = profile.chatId ?? existing.chatId;
    const nextUsername = profile.username !== undefined ? profile.username : existing.username;
    const nextFirstName = profile.firstName !== undefined ? profile.firstName : existing.firstName;
    if (
      nextChatId === existing.chatId &&
      nextUsername === existing.username &&
      nextFirstName === existing.firstName
    ) {
      return existing;
    }
    const updated = db
      .update(users)
      .set({
        chatId: nextChatId,
        username: nextUsername,
        firstName: nextFirstName,
        updatedAt: now,
      })
      .where(eq(users.id, existing.id))
      .returning()
      .get();
    return updated ?? existing;
  }

  const inserted = db
    .insert(users)
    .values({
      telegramId: profile.id,
      chatId: profile.chatId ?? profile.id,
      username: profile.username ?? null,
      firstName: profile.firstName ?? null,
      timezone: getDefaultTimezone(),
      settings: serializeSettings(DEFAULT_SETTINGS),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: users.telegramId,
      set: {
        chatId: profile.chatId ?? profile.id,
        username: profile.username ?? null,
        firstName: profile.firstName ?? null,
        updatedAt: now,
      },
    })
    .returning()
    .get();
  if (!inserted) throw new Error("failed to create telegram user");
  return inserted;
}

export async function updateUser(
  userId: number,
  patch: { timezone?: string; settings?: TaskSettings },
): Promise<UserRow | null> {
  const updates: { timezone?: string; settings?: string; updatedAt: string } = {
    updatedAt: new Date().toISOString(),
  };
  if (patch.timezone !== undefined) updates.timezone = patch.timezone;
  if (patch.settings !== undefined) updates.settings = serializeSettings(patch.settings);
  const row = db.update(users).set(updates).where(eq(users.id, userId)).returning().get();
  return row ?? null;
}
