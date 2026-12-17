import TaskManager from "@/components/TaskManager";
import { getConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const config = getConfig();
  if (config.error) {
    return (
      <main className="app-shell mx-auto grid min-h-screen max-w-md place-items-center" dir="rtl">
        <section className="w-full rounded-md border border-border bg-surface p-5 text-center">
          <h1 className="text-lg font-bold text-fg">پیکربندی سرور کامل نیست</h1>
          <p className="mt-2 text-sm leading-6 text-fg-muted">
            مدیر سرور باید تنظیمات تلگرام را بررسی کند و سرویس را دوباره راه‌اندازی کند.
          </p>
        </section>
      </main>
    );
  }
  return (
    <TaskManager
      telegramMode={config.mode === "telegram" || config.mode === "vps"}
      botUsername={config.botUsername || null}
    />
  );
}
