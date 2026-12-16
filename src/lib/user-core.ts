import { db } from "@/db/context";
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

function defaultTimezone() {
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

export function getUserByIdCore(userId: number): UserRow | null {
  return db.select().from(users).where(eq(users.id, userId)).get() ?? null;
}

export function getOrCreateLocalUserCore(): UserRow {
  const existing = db
    .select()
    .from(users)
    .where(isNull(users.telegramId))
    .orderBy(asc(users.id))
    .limit(1)
    .get();
  if (existing) return existing;
  const created = db
    .insert(users)
    .values({
      timezone: defaultTimezone(),
      settings: serializeSettings(DEFAULT_SETTINGS),
      updatedAt: new Date().toISOString(),
    })
    .returning()
    .get();
  if (!created) throw new Error("failed to create local user");
  return created;
}

export function getOrCreateTelegramUserCore(profile: {
  id: number;
  chatId?: number | null;
  username?: string | null;
  firstName?: string | null;
}): UserRow {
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
      timezone: defaultTimezone(),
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

/** ادغام PATCH تنظیمات روی آخرین نسخهٔ ردیف؛ باید داخل تراکنش فراخوانی شود. */
export function patchUserCore(
  userId: number,
  patch: { timezone?: string; settings?: Partial<TaskSettings> },
): UserRow | null {
  const current = getUserByIdCore(userId);
  if (!current) return null;
  const nextTimezone = patch.timezone ?? current.timezone;
  const currentSettings = parseSettings(current.settings);
  const nextSettings: TaskSettings = {
    intensityMode: patch.settings?.intensityMode ?? currentSettings.intensityMode,
    fixedMax: patch.settings?.fixedMax ?? currentSettings.fixedMax,
  };
  const updated = db
    .update(users)
    .set({
      timezone: nextTimezone,
      settings: serializeSettings(nextSettings),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(users.id, userId))
    .returning()
    .get();
  return updated ?? null;
}
