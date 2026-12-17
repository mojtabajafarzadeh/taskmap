import type { OperationInput, OperationResult } from "./operation-types";

export type StoreStub = {
  execute(kind: string, input: OperationInput): Promise<OperationResult>;
};

export type TaskmapWorkerEnv = {
  TASKMAP_STORE?: {
    getByName(name: string): StoreStub;
  };
};

const holder = globalThis as typeof globalThis & {
  __taskmapWorkerEnv?: TaskmapWorkerEnv;
};

export function exposeWorkerEnv(env: unknown) {
  if (!env || typeof env !== "object") return;
  const remap: Record<string, string> = {};
  for (const key of [
    "TASKMAP_MODE",
    "TASKMAP_RUNTIME",
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_WEBHOOK_SECRET",
    "TELEGRAM_WEBAPP_URL",
    "TELEGRAM_WEBHOOK_URL",
    "TELEGRAM_BOT_USERNAME",
    "TELEGRAM_DEFAULT_TIMEZONE",
    "TELEGRAM_INIT_DATA_MAX_AGE",
    "TELEGRAM_TEST_ENV",
    "TELEGRAM_API_BASE",
    "TELEGRAM_VPS_TRANSPORT",
  ]) {
    const value = (env as Record<string, unknown>)[key];
    if (typeof value === "string" && value.length > 0) remap[key] = value;
  }
  Object.assign(process.env, remap);
  holder.__taskmapWorkerEnv = env as TaskmapWorkerEnv;
}

export function getWorkerStoreStub(): StoreStub | null {
  return holder.__taskmapWorkerEnv?.TASKMAP_STORE?.getByName("global") ?? null;
}
