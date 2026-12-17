export type PollingStatus = {
  started: boolean;
  alive: boolean;
  ok: boolean;
  error: string | null;
};

const holder = globalThis as typeof globalThis & {
  __taskmapPollingStatus?: {
    started: boolean;
    aliveAt: number;
    ok: boolean;
    error: string | null;
  };
};

const MAX_ALIVE_AGE_MS = 90000;

/** شروع loop؛ از این لحظه polling در جریان است حتی اگر آخرین تلاش خطا داده باشد. */
export function markPollingStarted() {
  const current = holder.__taskmapPollingStatus;
  holder.__taskmapPollingStatus = {
    started: true,
    aliveAt: current?.aliveAt ?? Date.now(),
    ok: current?.ok ?? true,
    error: current?.error ?? null,
  };
}

export function markPollingAlive() {
  const current = holder.__taskmapPollingStatus;
  holder.__taskmapPollingStatus = {
    started: current?.started ?? true,
    aliveAt: Date.now(),
    ok: true,
    error: null,
  };
}

export function markPollingFailed(error: string) {
  const current = holder.__taskmapPollingStatus;
  holder.__taskmapPollingStatus = {
    started: current?.started ?? true,
    aliveAt: Date.now(),
    ok: false,
    error: error.replace(/\s+/g, " ").slice(0, 300),
  };
}

export function getPollingStatus(): PollingStatus {
  const status = holder.__taskmapPollingStatus;
  if (!status) return { started: false, alive: false, ok: false, error: null };
  return {
    started: status.started,
    alive: Date.now() - status.aliveAt <= MAX_ALIVE_AGE_MS,
    ok: status.ok,
    error: status.error,
  };
}

