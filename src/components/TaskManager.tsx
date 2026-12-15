"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ThemeToggle from "./ThemeToggle";
import Heatmap, { rangeFor, type Stats } from "./Heatmap";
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
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, done: !x.done } : x)));
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: selected, done: !task.done }),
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

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8" dir="rtl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">مدیریت تسک‌های روزانه</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">روی هر مربع بزن تا تسک‌های همان روز را ببینی.</p>
        </div>
        <div className="flex items-center gap-3 text-center">
          <ThemeToggle />
          <Stat label="روزهای متوالی کامل" value={fa(summary.streak)} />
          <Stat label="روزهای کامل" value={fa(summary.perfect)} />
          <Stat label="روزهای فعال" value={fa(summary.activeDays)} />
        </div>
      </header>

      <section className="rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {formatFull(selected)}
              {isToday && (
                <span className="mr-2 rounded-full bg-indigo-100 dark:bg-indigo-900/50 px-2 py-0.5 text-xs text-indigo-700 dark:text-indigo-300">امروز</span>
              )}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {tasks.length ? `${fa(doneCount)} از ${fa(tasks.length)} تسک انجام شده (${fa(pct)}٪)` : "تسکی برای این روز نیست"}
            </p>
          </div>
          {!isToday && (
            <button
              onClick={() => setSelected(today)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              برگشت به امروز
            </button>
          )}
        </div>

        <div className="mb-5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>

        <form onSubmit={addTask} className="mb-5 space-y-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4">
          <div className="flex gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder="تسک جدید..."
              className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 dark:focus:ring-indigo-900"
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              افزودن
            </button>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </form>

        {loading ? (
          <p className="py-6 text-center text-sm text-slate-400 dark:text-slate-500">در حال بارگذاری...</p>
        ) : tasks.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400 dark:text-slate-500">هنوز تسکی اضافه نشده است.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {tasks.map((task) => (
              <li key={task.id} className="group flex items-center gap-3 py-3">
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={() => toggle(task)}
                  className="h-5 w-5 cursor-pointer accent-emerald-600"
                />
                <span className={`flex-1 text-sm ${task.done ? "text-slate-400 dark:text-slate-500 line-through" : "text-slate-800 dark:text-slate-100"}`}>
                  {task.title}
                </span>
                {task.type === "daily" && (
                  <span className="rounded-full bg-sky-100 dark:bg-sky-900/50 px-2 py-0.5 text-xs text-sky-700 dark:text-sky-300">🔁 روزانه</span>
                )}
                <button
                  onClick={() => setToDelete(task)}
                  className="rounded-md px-2 py-1 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                  aria-label="حذف"
                >
                  حذف
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
        <h2 className="mb-4 text-sm font-semibold text-slate-700 dark:text-slate-200">نمای کلی فعالیت‌ها</h2>
        <Heatmap today={today} stats={stats} selected={selected} onSelect={setSelected} />
      </section>

      {askType && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          onClick={() => setAskType(false)}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 font-semibold text-slate-900 dark:text-slate-100">«{title.trim()}»</h3>
            <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">این تسک برای چه روزهایی باشد؟</p>
            <div className="space-y-2">
              <button
                onClick={() => createTask("once")}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                فقط برای {isToday ? "امروز" : "این روز"}
              </button>
              <button
                onClick={() => createTask("daily")}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white hover:bg-indigo-700"
              >
                🔁 تکرار هر روز
              </button>
            </div>
            <button
              onClick={() => setAskType(false)}
              className="mt-2 w-full rounded-lg px-4 py-2 text-sm text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {toDelete && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
          onClick={() => setToDelete(null)}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 font-semibold text-slate-900 dark:text-slate-100">حذف «{toDelete.title}»</h3>
            {toDelete.type === "daily" ? (
              <>
                <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">این تسک هر روز تکرار می‌شود. چطور حذف شود؟</p>
                <div className="space-y-2">
                  <button
                    onClick={() => remove(toDelete, "today")}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    فقط برای {isToday ? "امروز" : "این روز"}
                  </button>
                  <button
                    onClick={() => remove(toDelete, "all")}
                    className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
                  >
                    برای همه روزها (از این روز به بعد)
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">این تسک فقط مخصوص همین روز است. حذف شود؟</p>
                <button
                  onClick={() => remove(toDelete, "today")}
                  className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
                >
                  حذف
                </button>
              </>
            )}
            <button
              onClick={() => setToDelete(null)}
              className="mt-2 w-full rounded-lg px-4 py-2 text-sm text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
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
    <div className="rounded-xl bg-white dark:bg-slate-900 px-4 py-2 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700">
      <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">{value}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  );
}
