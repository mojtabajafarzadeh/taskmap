import { getInitData, isTelegramMiniApp } from "./telegram-client";

export function authHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  if (!isTelegramMiniApp()) return {};
  const initData = getInitData();
  return initData ? { Authorization: `tma ${initData}` } : {};
}

/** هر درخواست API از مینی‌اپ، initData را در هدر Authorization می‌فرستد. */
export async function apiFetch(input: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(authHeaders())) {
    headers.set(key, value);
  }
  if (
    init.body !== undefined &&
    init.body !== null &&
    typeof init.body === "string" &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(input, { ...init, headers });
}
