import { getInitData, isTelegramMiniApp } from "./telegram-client";

let sessionToken: string | null = null;

async function exchangeSession(): Promise<Response> {
  const initData = getInitData();
  if (!initData) {
    return new Response(JSON.stringify({ error: "init data is missing" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  const res = await fetch("/api/telegram/session", {
    method: "POST",
    headers: {
      Authorization: `tma ${initData}`,
      "Content-Type": "application/json",
    },
    body: "{}",
    cache: "no-store",
  });
  if (!res.ok) return res;
  const data = await res.json().catch(() => null);
  if (typeof data?.token !== "string" || data.token.length === 0) {
    return new Response(JSON.stringify({ error: "invalid session response" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  sessionToken = data.token;
  return res;
}

function withBearer(init: RequestInit): RequestInit {
  const headers = new Headers(init.headers);
  if (sessionToken) headers.set("Authorization", `Bearer ${sessionToken}`);
  if (
    init.body !== undefined &&
    init.body !== null &&
    typeof init.body === "string" &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }
  return { ...init, headers };
}

/**
 * در حالت تلگرام، ابتدا initData را به نشست ۱۲ ساعته تبدیل می‌کند و توکن را فقط
 * در حافظه نگه می‌دارد؛ هر درخواست API با Bearer می‌رود. در ۴۰۱ نشست دوباره
 * ساخته می‌شود و اگر initData منقضی شده باشد، همان ۴۰۱ به صفحه برمی‌گردد.
 */
export async function apiFetch(input: string, init: RequestInit = {}) {
  if (typeof window === "undefined") return fetch(input, init);
  if (!isTelegramMiniApp()) return fetch(input, init);

  if (!sessionToken) {
    const exchange = await exchangeSession();
    if (!exchange.ok) return exchange;
  }

  let res = await fetch(input, withBearer(init));
  if (res.status === 401) {
    sessionToken = null;
    const exchange = await exchangeSession();
    if (!exchange.ok) return exchange;
    res = await fetch(input, withBearer(init));
  }
  return res;
}
