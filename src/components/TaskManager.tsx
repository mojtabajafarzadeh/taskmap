"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ThemeToggle from "./ThemeToggle";
import Heatmap, { rangeFor, type IntensityMode, type Stats } from "./Heatmap";
import { addDays, fa, formatFull, toKey } from "@/lib/dates";

type Task = { id: number; title: string; type: "daily" | "once"; done: boolean };

export default function TaskManager() {
  const [today, setToday] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [stats, setStats] = useState<Stats>({});
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [askType, setAskType] = useState(false);
  const [toDelete, setToDelete] = useState<Task | null>(null);
  const [intensityMode, setIntensityMode] = useState<IntensityMode>("per-day");
  const [fixedMax, setFixedMax] = useState("4");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = toKey(new Date());
    setToday(t);
    setSelected(t);
  }, []);

  const loadStats = useCallback(async (t: string) => {
    const { start, end } = rangeFor(t);
    const res = await fetch(`/api/stats?from=${start}&to=${end}`);
    if (res.ok) setStats((await res.json()).stats);
  }, []);

  const loadTasks = useCallback(async (d: string) => {
    const res = await fetch(`/api/tasks?date=${d}`);
    if (res.ok) setTasks((await res.json()).tasks);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (today) loadStats(today);
  }, [today, loadStats]);

  useEffect(() => {
    if (selected) {
      setLoading(true);
      loadTasks(selected);
    }
  }, [selected, loadTasks]);

  const refresh = async () => {
    if (!today) return;
    await Promise.all([loadTasks(selected), loadStats(today)]);
  };

  function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    setAskType(true);
  }

  async function createTask(type: "daily" | "once") {
    const t = title.trim();
    setAskType(false);
    if (!t) return;
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: t, type, date: selected }),
    });
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? "خطا در ایجاد تسک");
      return;
    }
    setTitle("");
    await refresh();
  }

  async function toggle(task: Task) {
    const next = !task.done;
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, done: next } : x)));
    // رنگ خانه همان روز بلافاصله با تغییر تیک به‌روز می‌شود؛ منتظر
    // پاسخ سرور و بارگذاری کامل آمار نمی‌مانیم.
    setStats((prev) => {
      const s = prev[selected];
      if (!s) return prev;
      return {
        ...prev,
        [selected]: { ...s, done: Math.max(0, Math.min(s.total, s.done + (next ? 1 : -1))) },
      };
    });
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: selected, done: next }),
    });
    await refresh();
  }

  async function remove(task: Task, scope: "today" | "all") {
    setToDelete(null);
    await fetch(`/api/tasks/${task.id}?date=${selected}&scope=${scope}`, { method: "DELETE" });
    await refresh();
  }

  const summary = useMemo(() => {
    if (!today) return { streak: 0, perfect: 0, activeDays: 0 };
    let streak = 0;
    let day = today;
    const isPerfect = (d: string) => stats[d] && stats[d].done === stats[d].total;
    // اگر امروز هنوز کامل نشده، از دیروز شروع کن
    if (!isPerfect(day)) day = addDays(day, -1);
    while (isPerfect(day)) {
      streak++;
      day = addDays(day, -1);
    }
    const entries = Object.entries(stats).filter(([d]) => d <= today);
    return {
      streak,
      perfect: entries.filter(([, s]) => s.done === s.total).length,
      activeDays: entries.length,
    };
  }, [stats, today]);

  if (!today) return null;

  const doneCount = tasks.filter((t) => t.done).length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const isToday = selected === today;
  const parsedFixedMax = Number(fixedMax);
  const fixedMaxValue = Number.isInteger(parsedFixedMax) && parsedFixedMax > 0 ? parsedFixedMax : 1;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8" dir="rtl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-fg">مدیریت تسک‌های روزانه</h1>
          <p className="mt-1 text-sm text-fg-muted">روی هر مربع بزن تا تسک‌های همان روز را ببینی.</p>
        </div>
        <div className="flex items-center gap-3 text-center">
          <ThemeToggle />
          <Stat label="روزهای متوالی کامل" value={fa(summary.streak)} />
          <Stat label="روزهای کامل" value={fa(summary.perfect)} />
          <Stat label="روزهای فعال" value={fa(summary.activeDays)} />
        </div>
      </header>

      <section className="rounded-md border border-border bg-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-fg [font-kerning:normal] [font-feature-settings:'calt'_1,'liga'_1]">
              <span dir="rtl" className="[unicode-bidi:isolate]">{formatFull(selected).trim()}</span>
              {isToday && (
                <span dir="rtl" className="inline-flex items-center whitespace-nowrap rounded-full border border-accent-border bg-accent-muted px-2 py-0.5 text-xs font-semibold text-accent-fg [unicode-bidi:isolate]">امروز</span>
              )}
            </h2>
            <p className="mt-1 text-sm text-fg-muted">
              {tasks.length ? `${fa(doneCount)} از ${fa(tasks.length)} تسک انجام شده (${fa(pct)}٪)` : "تسکی برای این روز نیست"}
            </p>
          </div>
          {!isToday && (
            <button
              onClick={() => setSelected(today)}
              className="rounded-md border border-border px-3 py-1.5 text-sm text-fg hover:bg-surface-muted"
            >
              برگشت به امروز
            </button>
          )}
        </div>

        {tasks.length > 0 && (
          <div className="mb-5 h-2 overflow-hidden rounded-full bg-inset-track">
            <div className="h-full rounded-full bg-btn-primary transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}

        <form onSubmit={addTask} className="mb-5 space-y-3 rounded-md border border-border bg-surface p-4">
          <div className="flex gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder="تسک جدید..."
              className="min-w-0 flex-1 rounded-md border border-border bg-input px-3 py-2 text-sm text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30"
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="rounded-md border border-btn-primary-border bg-btn-primary px-4 py-2 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-btn-primary"
            >
              افزودن
            </button>
          </div>
          {error && <p className="text-sm text-danger-fg">{error}</p>}
        </form>

        {loading ? (
          <p className="py-6 text-center text-sm text-fg-muted">در حال بارگذاری...</p>
        ) : tasks.length === 0 ? (
          <p className="py-6 text-center text-sm text-fg-muted">هنوز تسکی اضافه نشده است.</p>
        ) : (
          <ul className="divide-y divide-border-muted">
            {tasks.map((task) => (
              <li key={task.id} className="group flex items-center gap-3 py-3">
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={() => toggle(task)}
                  className="h-5 w-5 cursor-pointer accent-btn-primary"
                />
                <span className={`flex-1 text-sm ${task.done ? "text-fg-muted line-through" : "text-fg"}`}>
                  {task.title}
                </span>
                {task.type === "daily" && (
                  <span className="rounded-full border border-accent-border bg-accent-muted px-2 py-0.5 text-xs text-accent-fg">🔁 روزانه</span>
                )}
                <button
                  onClick={() => setToDelete(task)}
                  className="rounded-md px-2 py-1 text-sm text-danger-fg hover:bg-danger-muted"
                  aria-label="حذف"
                >
                  حذف
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-md border border-border bg-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-fg">نمای کلی فعالیت‌ها</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="radiogroup"
              aria-label="مبنای شدت رنگ"
              className="flex rounded-full border border-border bg-input p-1"
            >
              <button
                type="button"
                role="radio"
                aria-checked={intensityMode === "per-day"}
                onClick={() => setIntensityMode("per-day")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  intensityMode === "per-day"
                    ? "bg-btn-primary text-btn-primary-fg"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                بر اساس تسک‌های روز
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={intensityMode === "fixed"}
                onClick={() => setIntensityMode("fixed")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  intensityMode === "fixed"
                    ? "bg-btn-primary text-btn-primary-fg"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                عدد ثابت
              </button>
            </div>
            {intensityMode === "fixed" && (
              <label className="flex items-center gap-2 text-xs text-fg-muted">
                حداکثر سبز کامل
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={fixedMax}
                  onChange={(e) => setFixedMax(e.target.value)}
                  onBlur={() => {
                    if (!Number.isInteger(Number(fixedMax)) || Number(fixedMax) < 1) setFixedMax("1");
                  }}
                  aria-label="عدد حداکثر سبز کامل"
                  className="w-20 rounded-md border border-border bg-input px-2 py-1.5 text-sm text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30"
                />
              </label>
            )}
          </div>
        </div>
        <Heatmap
          today={today}
          stats={stats}
          selected={selected}
          onSelect={setSelected}
          mode={intensityMode}
          fixedMax={fixedMaxValue}
        />
      </section>

      {askType && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay p-4"
          onClick={() => setAskType(false)}
        >
          <div className="w-full max-w-sm rounded-md border border-border bg-surface p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 font-semibold text-fg">«{title.trim()}»</h3>
            <p className="mb-4 text-sm text-fg-muted">این تسک برای چه روزهایی باشد؟</p>
            <div className="space-y-2">
              <button
                onClick={() => createTask("once")}
                className="w-full rounded-md border border-border px-4 py-2 text-sm hover:bg-surface-muted"
              >
                فقط برای {isToday ? "امروز" : "این روز"}
              </button>
              <button
                onClick={() => createTask("daily")}
                className="w-full rounded-md border border-btn-primary-border bg-btn-primary px-4 py-2 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
              >
                🔁 تکرار هر روز
              </button>
            </div>
            <button
              onClick={() => setAskType(false)}
              className="mt-2 w-full rounded-md px-4 py-2 text-sm text-fg-muted hover:bg-surface-muted"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {toDelete && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay p-4"
          onClick={() => setToDelete(null)}
        >
          <div className="w-full max-w-sm rounded-md border border-border bg-surface p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 font-semibold text-fg">حذف «{toDelete.title}»</h3>
            {toDelete.type === "daily" ? (
              <>
                <p className="mb-4 text-sm text-fg-muted">این تسک هر روز تکرار می‌شود. چطور حذف شود؟</p>
                <div className="space-y-2">
                  <button
                    onClick={() => remove(toDelete, "today")}
                    className="w-full rounded-md border border-border px-4 py-2 text-sm hover:bg-surface-muted"
                  >
                    فقط برای {isToday ? "امروز" : "این روز"}
                  </button>
                  <button
                    onClick={() => remove(toDelete, "all")}
                    className="w-full rounded-md bg-danger px-4 py-2 text-sm font-semibold text-on-emphasis hover:opacity-90"
                  >
                    برای همه روزها (از این روز به بعد)
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mb-4 text-sm text-fg-muted">این تسک فقط مخصوص همین روز است. حذف شود؟</p>
                <button
                  onClick={() => remove(toDelete, "today")}
                  className="w-full rounded-md bg-danger px-4 py-2 text-sm font-semibold text-on-emphasis hover:opacity-90"
                >
                  حذف
                </button>
              </>
            )}
            <button
              onClick={() => setToDelete(null)}
              className="mt-2 w-full rounded-md px-4 py-2 text-sm text-fg-muted hover:bg-surface-muted"
            >
              انصراف
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-surface px-4 py-2">
      <div className="text-lg font-semibold text-fg">{value}</div>
      <div className="text-[11px] text-fg-muted">{label}</div>
    </div>
  );
}
