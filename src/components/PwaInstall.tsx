"use client";

import { useEffect, useState } from "react";
import { isTelegramMiniApp } from "@/lib/telegram-client";

type InstallEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function PwaInstall() {
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [inTelegram, setInTelegram] = useState<boolean | null>(null);

  useEffect(() => {
    const telegram = isTelegramMiniApp();
    setInTelegram(telegram);
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const appleNavigator = navigator as Navigator & { standalone?: boolean };
    const syncDisplay = () => setStandalone(displayMode.matches || appleNavigator.standalone === true);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallEvent);
    };
    const onInstalled = () => {
      setPrompt(null);
      setStandalone(true);
    };

    syncDisplay();
    setIos(window.isSecureContext && (/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)));
    displayMode.addEventListener("change", syncDisplay);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // نصب PWA و Service Worker داخل WebView تلگرام معنا ندارد؛ فقط در مرورگر ثبت شود.
    if (!telegram && process.env.NODE_ENV === "production" && window.isSecureContext && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((error) => {
        console.warn("Could not register the TaskMap service worker", error);
      });
    }

    return () => {
      displayMode.removeEventListener("change", syncDisplay);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (inTelegram !== false) return null;
  if (standalone || (!ios && !prompt)) return null;

  async function install() {
    if (!prompt) {
      setShowHelp((open) => !open);
      return;
    }
    setPrompt(null);
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === "accepted") setStandalone(true);
    } catch {
      // The browser menu can still offer installation if the prompt expired.
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={install}
        aria-label="نصب تسک‌مپ"
        title="نصب تسک‌مپ"
        aria-expanded={ios && !prompt ? showHelp : undefined}
        aria-controls={showHelp ? "pwa-install-help" : undefined}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-btn-secondary-border bg-btn-secondary px-2.5 text-sm font-semibold text-fg hover:bg-btn-secondary-hover"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4" />
        </svg>
        <span className="hidden sm:inline">نصب</span>
      </button>
      {showHelp && (
        <div id="pwa-install-help" className="absolute end-0 top-full z-20 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-surface p-3 text-sm leading-6 text-fg shadow-lg">
          در Safari از منوی اشتراک‌گذاری، «افزودن به صفحهٔ اصلی» (Add to Home Screen) را بزن و اگر گزینهٔ «باز کردن به‌عنوان وب‌اپ» را دیدی، آن را فعال کن.
        </div>
      )}
    </div>
  );
}
