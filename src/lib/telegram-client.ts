import { isValidDate } from "./dates";

type TelegramBackButton = {
  show: () => void;
  hide: () => void;
  onClick: (callback: () => void) => void;
  offClick: (callback: () => void) => void;
};

type TelegramHapticFeedback = {
  impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  notificationOccurred: (type: "error" | "success" | "warning") => void;
  selectionChanged: () => void;
};

export type TelegramWebApp = {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: { id: number };
  };
  colorScheme?: "light" | "dark";
  themeParams?: Record<string, string>;
  isVersionAtLeast?: (version: string) => boolean;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  onEvent: (event: string, handler: () => void) => void;
  offEvent: (event: string, handler: () => void) => void;
  BackButton?: TelegramBackButton;
  HapticFeedback?: TelegramHapticFeedback;
  openTelegramLink?: (url: string) => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  if (typeof window === "undefined") return null;
  return window.Telegram?.WebApp ?? null;
}

export function isTelegramMiniApp(): boolean {
  const app = getTelegramWebApp();
  return Boolean(app && typeof app.initData === "string" && app.initData.length > 0);
}

export function getInitData(): string {
  return getTelegramWebApp()?.initData ?? "";
}

export function getDeviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** پارامترهای شروع وب‌اپ (دکمهٔ web_app یا startapp)؛ فقط برای نمای اولیه، نه احراز هویت. */
export function getStartParams(): { date?: string; action?: string } {
  if (typeof window === "undefined") return {};
  const out: { date?: string; action?: string } = {};
  const search = new URLSearchParams(window.location.search);
  const date = search.get("date");
  const action = search.get("action");
  if (date && isValidDate(date)) out.date = date;
  if (action === "add" || action === "settings" || action === "guide") out.action = action;

  const startParam =
    search.get("tgWebAppStartParam") ??
    getTelegramWebApp()?.initDataUnsafe?.start_param ??
    null;
  if (startParam) {
    if (startParam.includes("=")) {
      const params = new URLSearchParams(startParam);
      const pDate = params.get("date");
      const pAction = params.get("action");
      if (!out.date && pDate && isValidDate(pDate)) out.date = pDate;
      if (!out.action && (pAction === "add" || pAction === "settings" || pAction === "guide")) {
        out.action = pAction;
      }
    } else if (!out.date && isValidDate(startParam)) {
      out.date = startParam;
    } else if (!out.action && (startParam === "add" || startParam === "settings" || startParam === "guide")) {
      out.action = startParam;
    }
  }
  return out;
}

export function hapticImpact(style: "light" | "medium" | "heavy" | "rigid" | "soft") {
  const app = getTelegramWebApp();
  if (!app?.HapticFeedback) return;
  try {
    app.HapticFeedback.impactOccurred(style);
  } catch {
    // در نسخه‌های قدیمی یا مرورگر معمولی بی‌صدا رد می‌شود
  }
}

export function hapticNotification(type: "error" | "success" | "warning") {
  const app = getTelegramWebApp();
  if (!app?.HapticFeedback) return;
  try {
    app.HapticFeedback.notificationOccurred(type);
  } catch {
    // بی‌صدا
  }
}

/** هماهنگ‌کردن رنگ هدر/پس‌زمینه/نوار پایین تلگرام با توکن‌های تم فعلی */
export function syncTelegramColors(app = getTelegramWebApp()) {
  if (!app || typeof document === "undefined") return;
  const styles = getComputedStyle(document.documentElement);
  const canvas = styles.getPropertyValue("--bg-canvas").trim();
  const surface = styles.getPropertyValue("--bg-surface").trim();
  const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
  const bg = isHex(canvas) ? canvas : null;
  const header = isHex(surface) ? surface : bg;
  try {
    if (header) app.setHeaderColor?.(header);
    if (bg) app.setBackgroundColor?.(bg);
    if (header) app.setBottomBarColor?.(header);
  } catch {
    // رنگ‌ها اختیاری‌اند؛ خطا نباید برنامه را متوقف کند
  }
}

/** راه‌اندازی مینی‌اپ تلگرام: ready/expand، هماهنگی تم و رنگ‌ها */
export function initTelegramWebApp(app: TelegramWebApp): () => void {
  try {
    const stored = window.localStorage.getItem("theme");
    if (!stored && app.colorScheme) {
      document.documentElement.classList.toggle("dark", app.colorScheme !== "light");
    }
  } catch {
    // ignore
  }
  try {
    app.ready();
  } catch {
    // ignore
  }
  try {
    app.expand();
  } catch {
    // ignore
  }
  syncTelegramColors(app);

  const onThemeChanged = () => {
    try {
      const stored = window.localStorage.getItem("theme");
      if (!stored) {
        const dark = app.colorScheme !== "light";
        const root = document.documentElement;
        root.classList.add("theme-switching");
        root.classList.toggle("dark", dark);
        window.setTimeout(() => root.classList.remove("theme-switching"), 350);
      }
    } catch {
      // ignore
    }
    syncTelegramColors(app);
  };

  try {
    app.onEvent("themeChanged", onThemeChanged);
  } catch {
    // ignore
  }
  return () => {
    try {
      app.offEvent("themeChanged", onThemeChanged);
    } catch {
      // ignore
    }
  };
}
