export type PollingStatus = {
  alive: boolean;
  ok: boolean;
  error: string | null;
};

const holder = globalThis as typeof globalThis & {
  __taskmapPollingStatus?: {
    aliveAt: number;
    ok: boolean;
    error: string | null;
  };
};

const MAX_ALIVE_AGE_MS = 90000;

export function markPollingAlive() {
  holder.__taskmapPollingStatus = { aliveAt: Date.now(), ok: true, error: null };
}

export function markPollingFailed(error: string) {
  holder.__taskmapPollingStatus = {
    aliveAt: Date.now(),
    ok: false,
    error: error.replace(/\s+/g, " ").slice(0, 300),
  };
}

export function getPollingStatus(): PollingStatus {
  const status = holder.__taskmapPollingStatus;
  if (!status) return { alive: false, ok: false, error: null };
  return {
    alive: Date.now() - status.aliveAt <= MAX_ALIVE_AGE_MS,
    ok: status.ok,
    error: status.error,
  };
}
