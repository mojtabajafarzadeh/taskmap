import {
  DEFAULT_SETTINGS,
  getOrCreateLocalUserCore,
  getOrCreateTelegramUserCore,
  getUserByIdCore,
  parseSettings,
  patchUserCore,
  publicUser,
  serializeSettings,
  type TaskSettings,
  type UserRow,
} from "./user-core";
import { runTx } from "./tx";

export { DEFAULT_SETTINGS, parseSettings, publicUser, serializeSettings };
export type { TaskSettings, UserRow };

export async function getUserById(userId: number): Promise<UserRow | null> {
  return getUserByIdCore(userId);
}

export async function getOrCreateLocalUser(): Promise<UserRow> {
  return runTx(() => getOrCreateLocalUserCore());
}

export async function getOrCreateTelegramUser(profile: {
  id: number;
  chatId?: number | null;
  username?: string | null;
  firstName?: string | null;
}): Promise<UserRow> {
  return runTx(() => getOrCreateTelegramUserCore(profile));
}

export async function patchUser(
  userId: number,
  patch: { timezone?: string; settings?: Partial<TaskSettings> },
): Promise<UserRow | null> {
  return runTx(() => patchUserCore(userId, patch));
}
