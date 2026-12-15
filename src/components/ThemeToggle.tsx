"use client";

import { useEffect, useState } from "react";

function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 10.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z" />
      <path d="M8 0a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V.75A.75.75 0 0 1 8 0Zm0 13.25a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0V14a.75.75 0 0 1 .75-.75ZM3.35 2.05a.75.75 0 0 1 1.06 0l1.06 1.06a.75.75 0 1 1-1.06 1.06L3.35 3.11a.75.75 0 0 1 0-1.06Zm7.07 9.19a.75.75 0 0 1 1.06 0l1.06 1.06a.75.75 0 0 1-1.06 1.06l-1.06-1.06a.75.75 0 0 1 0-1.06ZM0 8a.75.75 0 0 1 .75-.75h1.5a.75.75 0 1 1 0 1.5H.75A.75.75 0 0 1 0 8Zm13.25 0a.75.75 0 0 1 .75-.75h1.5a.75.75 0 1 1 0 1.5h-1.5a.75.75 0 0 1-.75-.75ZM3.35 13.95a.75.75 0 0 1-1.06-1.06l1.06-1.06a.75.75 0 0 1 1.06 1.06l-1.06 1.06a.75.75 0 0 1-1.06 0Zm7.07-9.19a.75.75 0 0 1-1.06-1.06l1.06-1.06a.75.75 0 0 1 1.06 1.06l-1.06 1.06a.75.75 0 0 1-1.06 0Z" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M9.598 1.591a.75.75 0 0 1 .785-.975 7.5 7.5 0 0 1 6.02 8.364c-.297 1.43-1.164 2.672-2.44 3.42a7.51 7.51 0 0 1-3.663.866 7.5 7.5 0 0 1-7.008-4.19 7.5 7.5 0 0 1 1.077-6.57c.88-1.347 2.129-2.328 3.56-2.914a.75.75 0 0 1 .975.785c-.25.97-.17 1.98.242 2.866a.75.75 0 0 1-.125.835.75.75 0 0 1-1.066-.125 4.53 4.53 0 0 0-.356-3.145 6.008 6.008 0 0 0-2.72 2.31 5.998 5.998 0 0 0-.865 5.28 6 6 0 0 0 5.647 3.378 6.01 6.01 0 0 0 2.947-.697c1.016-.594 1.7-1.58 1.937-2.718a6 6 0 0 0-4.959-6.44Z" />
    </svg>
  );
}

export default function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
    setDark(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "تغییر به حالت روشن" : "تغییر به حالت تاریک"}
      title={dark ? "حالت روشن" : "حالت تاریک"}
      className="grid h-10 w-10 place-items-center rounded-md border border-btn-secondary-border bg-btn-secondary text-fg-muted hover:bg-btn-secondary-hover hover:text-fg"
    >
      <span suppressHydrationWarning className="grid place-items-center">
        {dark === null ? <MoonIcon /> : dark ? <SunIcon /> : <MoonIcon />}
      </span>
    </button>
  );
}
