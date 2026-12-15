"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ThemeToggle from "./ThemeToggle";
import PwaInstall from "./PwaInstall";
import Heatmap, { rangeFor, type IntensityMode, type Stats } from "./Heatmap";
import { addDays, dailyStartDate, fa, formatFull, todayKey } from "@/lib/dates";

type Task = { id: number; title: string; type: "daily" | "once"; done: boolean };
type DayLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "loaded"; tasks: Task[] };
type DeleteTarget = { task: Task; date: string };

async function responseError(res: Response, fallback: string) {
  const data = await res.json().catch(() => null);
  return typeof data?.error === "string" ? data.error : fallback;
}

export default function TaskManager() {
  const [today, setToday] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [stats, setStats] = useState<Stats>({});
  const [dayLoads, setDayLoads] = useState<Record<string, DayLoad>>({});
  const [title, setTitle] = useState("");
  const [askTypeDate, setAskTypeDate] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [intensityMode, setIntensityMode] = useState<IntensityMode>("per-day");
  const [fixedMax, setFixedMax] = useState("4");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set());

  const taskLoadSeq = useRef<Record<string, number>>({});
  const statsSeq = useRef(0);
  const pendingIdsRef = useRef<Set<number>>(new Set());
  const prevTodayRef = useRef<string | null>(null);

  useEffect(() => {
    const syncToday = () => {
      const next = todayKey();
      setToday((prev) => (prev === next ? prev : next));
    };
    syncToday();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleMidnight = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 50);
      timer = setTimeout(() => {
        syncToday();
        scheduleMidnight();
      }, Math.max(1000, next.getTime() - now.getTime()));
    };
    scheduleMidnight();
    const onVisibility = () => {
      if (document.visibilityState === "visible") syncToday();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", syncToday);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", syncToday);
    };
  }, []);

  // اگر کاربر روی «امروز» بوده، با عوض شدن روز محلی به امروز جدید برود.
  useEffect(() => {
    if (!today) return;
    const prev = prevTodayRef.current;
    prevTodayRef.current = today;
    setSelected((cur) => (cur === "" || (prev !== null && cur === prev) ? today : cur));
  }, [today]);

  const loadStats = useCallback(async (t: string) => {
    const seq = ++statsSeq.current;
    const { start, end } = rangeFor(t);
    try {
      const res = await fetch(`/api/stats?from=${start}&to=${end}`);
      if (!res.ok) throw new Error(await responseError(res, "خطا در دریافت آمار"));
      const data = await res.json();
      if (seq !== statsSeq.current) return;
      if (data && data.stats && typeof data.stats === "object") setStats(data.stats);
    } catch {
      // خطای آمار نباید جریان کار با تسک‌ها را متوقف کند.
    }
  }, []);

  // هر پاسخ با تاریخ خودش ذخیره می‌شود و فقط آخرین درخواست هر تاریخ معتبر است.
  const loadTasks = useCallback(async (date: string, quiet = false) => {
    const seq = (taskLoadSeq.current[date] ?? 0) + 1;
    taskLoadSeq.current[date] = seq;
    if (!quiet) setDayLoads((prev) => ({ ...prev, [date]: { status: "loading" } }));
    try {
      const res = await fetch(`/api/tasks?date=${encodeURIComponent(date)}`);
      if (!res.ok) throw new Error(await responseError(res, "خطا در دریافت تسک‌ها"));
      const data = await res.json();
      if (!Array.isArray(data?.tasks)) throw new Error("پاسخ سرور نامعتبر است");
      if (taskLoadSeq.current[date] !== seq) return;
      setDayLoads((prev) => ({ ...prev, [date]: { status: "loaded", tasks: data.tasks } }));
    } catch (err) {
      if (taskLoadSeq.current[date] !== seq) return;
      const message = err instanceof Error ? err.message : "خطا در دریافت تسک‌ها";
      if (quiet) {
        setActionError(message);
        setDayLoads((prev) => {
          if (prev[date]?.status === "loaded") return prev;
          return { ...prev, [date]: { status: "error", message } };
        });
      } else {
        setDayLoads((prev) => ({ ...prev, [date]: { status: "error", message } }));
      }
    }
  }, []);

  useEffect(() => {
    if (today) loadStats(today);
  }, [today, loadStats]);

  useEffect(() => {
    if (selected) loadTasks(selected);
  }, [selected, loadTasks]);

  const selectDate = useCallback(
    (date: string) => {
      if (date === selected) return;
      setSelected(date);
      setActionError("");
      setDayLoads((prev) => ({ ...prev, [date]: { status: "loading" } }));
    },
    [selected],
  );

  function selectFromHeatmap(date: string) {
    selectDate(date);
    if (window.matchMedia("(max-width: 63.999rem), (pointer: coarse)").matches) {
      document.getElementById("daily-tasks")?.scrollIntoView({ block: "start" });
    }
  }

  const refreshDay = useCallback(
    async (date: string) => {
      await Promise.all([loadTasks(date, true), loadStats(todayKey())]);
    },
    [loadTasks, loadStats],
  );

  const updateTasksForDate = useCallback((date: string, update: (tasks: Task[]) => Task[]) => {
    setDayLoads((prev) => {
      const day = prev[date];
      if (!day || day.status !== "loaded") return prev;
      return { ...prev, [date]: { status: "loaded", tasks: update(day.tasks) } };
    });
  }, []);

  const adjustStatsDone = useCallback((date: string, delta: number) => {
    setStats((prev) => {
      const s = prev[date];
      if (!s) return prev;
      return {
        ...prev,
        [date]: { ...s, done: Math.max(0, Math.min(s.total, s.done + delta)) },
      };
    });
  }, []);

  const setTaskPending = useCallback((id: number, pending: boolean) => {
    if (pending) pendingIdsRef.current.add(id);
    else pendingIdsRef.current.delete(id);
    setPendingIds(new Set(pendingIdsRef.current));
  }, []);

  function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !selected) return;
    setError("");
    setAskTypeDate(selected);
  }

  async function createTask(type: "daily" | "once") {
    const t = title.trim();
    const date = askTypeDate;
    setAskTypeDate(null);
    if (!t || !date) return;
    setActionError("");
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: t, type, date }),
      });
      if (!res.ok) {
        setError(await responseError(res, "خطا در ایجاد تسک"));
        return;
      }
      setTitle("");
      await refreshDay(date);
    } catch {
      setError("خطا در ایجاد تسک");
    }
  }

  async function toggle(task: Task, date: string) {
    if (pendingIdsRef.current.has(task.id)) return;
    setActionError("");
    setTaskPending(task.id, true);
    const next = !task.done;
    updateTasksForDate(date, (list) =>
      list.map((x) => (x.id === task.id ? { ...x, done: next } : x)),
    );
    // رنگ خانه همان روز بلافاصله با تغییر تیک به‌روز می‌شود؛ منتظر
    // پاسخ سرور و بارگذاری کامل آمار نمی‌مانیم.
    adjustStatsDone(date, next ? 1 : -1);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, done: next }),
      });
      if (!res.ok) throw new Error(await responseError(res, "خطا در ذخیره تغییر"));
      await refreshDay(date);
    } catch (err) {
      updateTasksForDate(date, (list) =>
        list.map((x) => (x.id === task.id ? { ...x, done: task.done } : x)),
      );
      adjustStatsDone(date, next ? -1 : 1);
      setActionError(err instanceof Error ? err.message : "خطا در ذخیره تغییر");
    } finally {
      setTaskPending(task.id, false);
    }
  }

  async function remove(target: DeleteTarget, scope: "today" | "all") {
    setDeleteError("");
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/tasks/${target.task.id}?date=${encodeURIComponent(target.date)}&scope=${scope}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error(await responseError(res, "خطا در حذف تسک"));
      setToDelete(null);
      updateTasksForDate(target.date, (list) => list.filter((x) => x.id !== target.task.id));
      await refreshDay(target.date);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "خطا در حذف تسک");
    } finally {
      setDeleting(false);
    }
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

  if (!today || !selected) return null;

  const view = dayLoads[selected];
  const loadedTasks = view?.status === "loaded" ? view.tasks : null;
  const doneCount = loadedTasks ? loadedTasks.filter((t) => t.done).length : 0;
  const pct = loadedTasks && loadedTasks.length ? Math.round((doneCount / loadedTasks.length) * 100) : 0;
  const isToday = selected === today;
  const askDate = askTypeDate;
  const askDailyStart = askDate ? dailyStartDate(askDate, today) : today;
  const tasksSummary =
    view?.status === "error"
      ? "دریافت تسک‌های این روز ناموفق بود"
      : loadedTasks === null
        ? "در حال بارگذاری..."
        : loadedTasks.length
          ? `${fa(doneCount)} از ${fa(loadedTasks.length)} تسک انجام شده (${fa(pct)}٪)`
          : "تسکی برای این روز نیست";
  const parsedFixedMax = Number(fixedMax);
  const fixedMaxValue = Number.isInteger(parsedFixedMax) && parsedFixedMax > 0 ? parsedFixedMax : 1;

  return (
    <main className="app-shell mx-auto max-w-5xl space-y-4 sm:space-y-6" dir="rtl">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-fg sm:text-2xl">مدیریت تسک‌های روزانه</h1>
          <p className="mt-1 text-sm leading-6 text-fg-muted">برای دیدن تسک‌های هر روز، آن را در تقویم انتخاب کن.</p>
        </div>
        <div className="relative flex items-center gap-1.5 sm:gap-2">
          <PwaInstall />
          <ThemeToggle />
        </div>
        <div className="col-span-2 grid grid-cols-3 gap-2 text-center sm:gap-3">
          <Stat label="روزهای متوالی کامل" value={fa(summary.streak)} />
          <Stat label="روزهای کامل" value={fa(summary.perfect)} />
          <Stat label="روزهای فعال" value={fa(summary.activeDays)} />
        </div>
      </header>

      <section id="daily-tasks" className="scroll-mt-4 rounded-md border border-border bg-surface p-3 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-fg sm:text-lg [font-kerning:normal] [font-feature-settings:'calt'_1,'liga'_1]">
              <span dir="rtl" className="[unicode-bidi:isolate]">{formatFull(selected).trim()}</span>
              {isToday && (
                <span dir="rtl" className="inline-flex items-center whitespace-nowrap rounded-full border border-accent-border bg-accent-muted px-2 py-0.5 text-xs font-semibold text-accent-fg [unicode-bidi:isolate]">امروز</span>
              )}
            </h2>
            <p className="mt-1 text-sm text-fg-muted">{tasksSummary}</p>
          </div>
          {!isToday && (
            <button
              onClick={() => selectDate(today)}
              className="min-h-11 rounded-md border border-border px-3 py-1.5 text-sm text-fg hover:bg-surface-muted"
            >
              برگشت به امروز
            </button>
          )}
        </div>

        {loadedTasks && loadedTasks.length > 0 && (
          <div className="mb-5 h-2 overflow-hidden rounded-full bg-inset-track">
            <div className="h-full rounded-full bg-btn-primary transition-all" style={{ width: `${pct}%` }} />
          </div>
        )}

        {actionError && (
          <p role="alert" className="mb-4 text-sm text-danger-fg">{actionError}</p>
        )}

        <form onSubmit={addTask} className="mb-4 space-y-3 rounded-md border border-border bg-surface p-2.5 sm:mb-5 sm:p-4">
          <div className="flex gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              dir="auto"
              aria-label="عنوان تسک جدید"
              placeholder="تسک جدید..."
              className="min-h-11 min-w-0 flex-1 rounded-md border border-border bg-input px-3 py-2 text-base text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30 sm:text-sm"
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="min-h-11 shrink-0 rounded-md border border-btn-primary-border bg-btn-primary px-3 py-2 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-btn-primary sm:px-4"
            >
              افزودن
            </button>
          </div>
          {selected !== today && (
            <p className="text-xs leading-5 text-fg-muted">
              {selected < today
                ? "این روز گذشته است: تسک تک‌روزه برای همین روز ثبت می‌شود، اما تسک روزانه از امروز شروع می‌شود."
                : "این روز آینده است: تسک تک‌روزه برای همین روز ثبت می‌شود و تسک روزانه از همین روز به بعد تکرار می‌شود."}
            </p>
          )}
          {error && <p className="text-sm text-danger-fg">{error}</p>}
        </form>

        {view?.status === "loaded" ? (
          view.tasks.length === 0 ? (
            <p className="py-6 text-center text-sm text-fg-muted">هنوز تسکی اضافه نشده است.</p>
          ) : (
            <ul className="divide-y divide-border-muted">
              {view.tasks.map((task) => {
                const pending = pendingIds.has(task.id);
                return (
                  <li key={task.id} className="group flex items-center gap-1.5 py-2 sm:gap-3">
                    <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 sm:gap-3">
                      <span className="grid size-8 shrink-0 place-items-center">
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() => toggle(task, selected)}
                          disabled={pending}
                          className="size-5 cursor-pointer accent-btn-primary disabled:cursor-wait disabled:opacity-60"
                        />
                      </span>
                      <span className="min-w-0">
                        <span dir="auto" className={`block text-sm [overflow-wrap:anywhere] ${task.done ? "text-fg-muted line-through" : "text-fg"}`}>
                          {task.title}
                        </span>
                        {task.type === "daily" && (
                          <span className="mt-1 inline-block rounded-full border border-accent-border bg-accent-muted px-2 py-0.5 text-xs text-accent-fg">🔁 روزانه</span>
                        )}
                      </span>
                    </label>
                    <button
                      onClick={() => {
                        setDeleteError("");
                        setToDelete({ task, date: selected });
                      }}
                      disabled={pending || deleting}
                      className="min-h-11 min-w-11 shrink-0 rounded-md px-2 py-1 text-sm text-danger-fg hover:bg-danger-muted disabled:cursor-not-allowed disabled:opacity-60"
                      aria-label={`حذف ${task.title}`}
                    >
                      حذف
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : view?.status === "error" ? (
          <div className="py-6 text-center">
            <p className="text-sm text-danger-fg">{view.message}</p>
            <button
              onClick={() => loadTasks(selected)}
              className="mt-3 rounded-md border border-border px-3 py-1.5 text-sm text-fg hover:bg-surface-muted"
            >
              تلاش مجدد
            </button>
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-fg-muted">در حال بارگذاری...</p>
        )}
      </section>

      <section className="min-w-0 rounded-md border border-border bg-surface p-3 sm:p-5">
        <div className="mb-3 flex flex-col gap-2 sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <h2 className="text-sm font-semibold text-fg">نمای کلی فعالیت‌ها</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="مبنای شدت رنگ"
              className="grid w-full grid-cols-2 rounded-full border border-border bg-input p-1 sm:w-auto"
            >
              <button
                type="button"
                aria-pressed={intensityMode === "per-day"}
                onClick={() => setIntensityMode("per-day")}
                className={`min-h-10 rounded-full px-2 py-1 text-xs font-medium transition-colors sm:px-3 ${
                  intensityMode === "per-day"
                    ? "bg-btn-primary text-btn-primary-fg"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                بر اساس تسک‌های روز
              </button>
              <button
                type="button"
                aria-pressed={intensityMode === "fixed"}
                onClick={() => setIntensityMode("fixed")}
                className={`min-h-10 rounded-full px-2 py-1 text-xs font-medium transition-colors sm:px-3 ${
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
                  className="min-h-11 w-20 rounded-md border border-border bg-input px-2 py-1.5 text-base text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30 sm:text-sm"
                />
              </label>
            )}
          </div>
        </div>
        <Heatmap
          today={today}
          stats={stats}
          selected={selected}
          onSelect={selectFromHeatmap}
          mode={intensityMode}
          fixedMax={fixedMaxValue}
        />
      </section>

      {askDate && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay task-dialog-overlay"
          onClick={() => setAskTypeDate(null)}
        >
          <div className="max-h-full w-full max-w-sm overflow-y-auto rounded-md border border-border bg-surface p-4 sm:p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 font-semibold text-fg [overflow-wrap:anywhere]">«{title.trim()}»</h3>
            <p className="mb-3 text-sm text-fg-muted">این تسک برای چه روزهایی باشد؟</p>
            {askDate !== today && (
              <p className="mb-4 rounded-md border border-border bg-surface-muted px-3 py-2 text-xs leading-5 text-fg-muted">
                {askDate < today
                  ? `این روز گذشته است؛ تسک روزانه از ${formatFull(askDailyStart).trim()} (امروز) شروع می‌شود و در این روز دیده نمی‌شود.`
                  : `این روز در آینده است؛ تسک روزانه از ${formatFull(askDailyStart).trim()} به بعد تکرار می‌شود.`}
              </p>
            )}
            <div className="space-y-2">
              <button
                onClick={() => createTask("once")}
                className="w-full rounded-md border border-border px-4 py-2 text-sm hover:bg-surface-muted"
              >
                فقط برای {askDate === today ? "امروز" : "این روز"}
              </button>
              <button
                onClick={() => createTask("daily")}
                className="w-full rounded-md border border-btn-primary-border bg-btn-primary px-4 py-2 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
              >
                🔁 تکرار هر روز
              </button>
            </div>
            <button
              onClick={() => setAskTypeDate(null)}
              className="mt-2 w-full rounded-md px-4 py-2 text-sm text-fg-muted hover:bg-surface-muted"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {toDelete && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay task-dialog-overlay"
          onClick={() => {
            if (!deleting) setToDelete(null);
          }}
        >
          <div className="max-h-full w-full max-w-sm overflow-y-auto rounded-md border border-border bg-surface p-4 sm:p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 font-semibold text-fg [overflow-wrap:anywhere]">حذف «{toDelete.task.title}»</h3>
            <p className="mb-3 text-xs text-fg-muted">{formatFull(toDelete.date).trim()}</p>
            {toDelete.task.type === "daily" ? (
              <>
                <p className="mb-4 text-sm text-fg-muted">این تسک هر روز تکرار می‌شود. چطور حذف شود؟</p>
                <div className="space-y-2">
                  <button
                    onClick={() => remove(toDelete, "today")}
                    disabled={deleting}
                    className="w-full rounded-md border border-border px-4 py-2 text-sm hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    فقط برای {toDelete.date === today ? "امروز" : "این روز"}
                  </button>
                  <button
                    onClick={() => remove(toDelete, "all")}
                    disabled={deleting}
                    className="w-full rounded-md bg-danger px-4 py-2 text-sm font-semibold text-on-emphasis hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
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
                  disabled={deleting}
                  className="w-full rounded-md bg-danger px-4 py-2 text-sm font-semibold text-on-emphasis hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  حذف
                </button>
              </>
            )}
            {deleteError && (
              <p role="alert" className="mt-3 text-sm text-danger-fg">{deleteError}</p>
            )}
            <button
              onClick={() => setToDelete(null)}
              disabled={deleting}
              className="mt-2 w-full rounded-md px-4 py-2 text-sm text-fg-muted hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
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
    <div className="min-w-0 rounded-md border border-border bg-surface px-1.5 py-2 sm:px-4">
      <div className="text-lg font-semibold text-fg">{value}</div>
      <div className="text-[11px] leading-tight text-fg-muted sm:text-xs">{label}</div>
    </div>
  );
}
