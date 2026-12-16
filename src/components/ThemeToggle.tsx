"use client";

import { useEffect, useState } from "react";
import { syncTelegramColors } from "@/lib/telegram-client";

function SunIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="hidden dark:block"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="block dark:hidden"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export default function ThemeToggle() {
  const [, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const root = document.documentElement;
    const next = !root.classList.contains("dark");
    // Cross-fade the switch instead of snapping; class is removed after
    // the transition so first paint / reload stays flash-free.
    root.classList.add("theme-switching");
    root.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
    setDark(next);
    syncTelegramColors();
    window.setTimeout(() => root.classList.remove("theme-switching"), 350);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="تغییر تم"
      title="تغییر تم"
      className="grid h-11 w-11 place-items-center rounded-md border border-btn-secondary-border bg-btn-secondary text-fg-muted hover:bg-btn-secondary-hover hover:text-fg"
    >
      <span className="grid place-items-center">
        <SunIcon />
        <MoonIcon />
      </span>
    </button>
  );
}
