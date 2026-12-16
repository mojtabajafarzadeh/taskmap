"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ThemeToggle from "./ThemeToggle";
import PwaInstall from "./PwaInstall";
import Heatmap, { type IntensityMode } from "./Heatmap";
import {
  dailyStartDate,
  fa,
  formatFull,
  isValidDate,
  isValidTimeZone,
  rangeFor,
  todayKey,
  todayKeyIn,
} from "@/lib/dates";
import { summarizeStats, type Stats } from "@/lib/stats";
import { apiFetch } from "@/lib/api-client";
import {
  getDeviceTimeZone,
  getStartParams,
  getTelegramWebApp,
  hapticImpact,
  hapticNotification,
  initTelegramWebApp,
  isTelegramMiniApp,
} from "@/lib/telegram-client";

type Task = { id: number; title: string; type: "daily" | "once"; done: boolean; version: number };
type DayLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "loaded"; tasks: Task[] };
type DeleteTarget = { task: Task; date: string };
type EditTarget = { task: Task; date: string };

async function responseError(res: Response, fallback: string) {
  const data = await res.json().catch(() => null);
  return typeof data?.error === "string" ? data.error : fallback;
}

type Props = { telegramMode?: boolean; botUsername?: string | null };

export default function TaskManager({ telegramMode = false, botUsername = null }: Props) {
  const [today, setToday] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>("");
  const [stats, setStats] = useState<Stats>({});
  const [dayLoads, setDayLoads] = useState<Record<string, DayLoad>>({});
  const [title, setTitle] = useState("");
  const [askTypeDate, setAskTypeDate] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<DeleteTarget | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [intensityMode, setIntensityMode] = useState<IntensityMode>("per-day");
  const [fixedMax, setFixedMax] = useState("4");
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [statsStatus, setStatsStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [accountTimezone, setAccountTimezone] = useState<string | null>(null);
  const [deviceTimezone, setDeviceTimezone] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set());
  const [telegramChecked, setTelegramChecked] = useState(!telegramMode);
  const [inTelegram, setInTelegram] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [bootstrapped, setBootstrapped] = useState(false);

  const taskLoadSeq = useRef<Record<string, number>>({});
  const statsSeq = useRef(0);
  const pendingIdsRef = useRef<Set<number>>(new Set());
  const prevTodayRef = useRef<string | null>(null);
  const timezoneRef = useRef<string | null>(null);
  const startAppliedRef = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const createOpRef = useRef<{
    key: string;
    title: string;
    date: string;
    type: "daily" | "once";
  } | null>(null);
  const settingsChainRef = useRef<Promise<void>>(Promise.resolve());
  const mutatingRef = useRef(0);
  const refreshAfterMutationRef = useRef(false);

  const parsedFixedMax = Number(fixedMax);
  const fixedMaxValue = Number.isInteger(parsedFixedMax) && parsedFixedMax > 0 ? parsedFixedMax : 1;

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

  // تشخیص داخل بودن در مینی‌اپ تلگرام (initData غیرخالی) برای حالت عمومی.
  useEffect(() => {
    if (!telegramMode) {
      setTelegramChecked(true);
      return;
    }
    setInTelegram(isTelegramMiniApp());
    setTelegramChecked(true);
  }, [telegramMode]);

  // SDK تلگرام: ready/expand، هماهنگی تم و رنگ‌های هدر/پس‌زمینه.
  useEffect(() => {
    if (!telegramMode) return;
    const app = getTelegramWebApp();
    if (!app || !app.initData) return;
    return initTelegramWebApp(app);
  }, [telegramMode]);

  useEffect(() => {
    setDeviceTimezone(getDeviceTimeZone());
  }, []);

  // کاربر/تنظیمات/منطقهٔ زمانی از سرور؛ در حالت تلگرام initData در هدر فرستاده می‌شود.
  useEffect(() => {
    if (telegramMode && (!telegramChecked || !inTelegram)) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch("/api/me");
        if (res.status === 401) {
          if (!cancelled) setSessionExpired(true);
          return;
        }
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (cancelled) return;

        const settings = data?.user?.settings;
        if (settings && typeof settings === "object") {
          if (settings.intensityMode === "per-day" || settings.intensityMode === "fixed") {
            setIntensityMode(settings.intensityMode);
          }
          const max = Number(settings.fixedMax);
          if (Number.isInteger(max) && max >= 1) setFixedMax(String(max));
        }

        const userTz =
          typeof data?.user?.timezone === "string" && isValidTimeZone(data.user.timezone)
            ? data.user.timezone
            : null;
        if (userTz) {
          timezoneRef.current = userTz;
          setAccountTimezone(userTz);
        }
        const serverToday =
          typeof data?.today === "string" && isValidDate(data.today) ? data.today : null;
        if (serverToday) setToday(serverToday);
        // در حالت محلی، منطقهٔ زمانی دستگاه حفظ می‌شود؛ در حالت تلگرام فقط انتخاب صریح.
        if (!telegramMode) {
          const deviceTz = getDeviceTimeZone();
          if (deviceTz && isValidTimeZone(deviceTz) && deviceTz !== userTz) {
            const patch = await apiFetch("/api/me", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ timezone: deviceTz }),
            });
            if (patch.status === 401) {
              if (!cancelled) setSessionExpired(true);
              return;
            }
            if (patch.ok) {
              const patched = await patch.json().catch(() => null);
              if (cancelled) return;
              const tz =
                typeof patched?.user?.timezone === "string" &&
                isValidTimeZone(patched.user.timezone)
                  ? patched.user.timezone
                  : deviceTz;
              timezoneRef.current = tz;
              setAccountTimezone(tz);
              const patchedToday =
                typeof patched?.today === "string" && isValidDate(patched.today)
                  ? patched.today
                  : serverToday;
              if (patchedToday) setToday(patchedToday);
            }
          }
        }
      } catch {
        // اگر /api/me در دسترس نبود، بارگذاری تسک‌ها/آمار خطای خودش را نشان می‌دهد.
      } finally {
        if (!cancelled) setBootstrapped(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [telegramMode, telegramChecked, inTelegram]);

  // پارامترهای شروع دکمهٔ web_app: تاریخ/افزودن/تنظیمات.
  useEffect(() => {
    if (!telegramChecked || !bootstrapped || !today) return;
    if (startAppliedRef.current) return;
    startAppliedRef.current = true;
    const params = getStartParams();
    if (params.date && isValidDate(params.date) && params.date !== selected) {
      const date = params.date;
      setSelected(date);
      setDayLoads((prev) => ({ ...prev, [date]: { status: "loading" } }));
    }
    if (params.action === "add") {
      window.setTimeout(() => {
        titleInputRef.current?.focus();
        titleInputRef.current?.scrollIntoView({ block: "center" });
      }, 120);
    } else if (params.action === "settings") {
      window.setTimeout(() => setShowSettings(true), 120);
    } else if (params.action === "guide") {
      window.setTimeout(() => setShowGuide(true), 120);
    }
  }, [telegramChecked, bootstrapped, today, selected]);

  // دکمهٔ Back تلگرام برای بستن مودال‌ها.
  useEffect(() => {
    const back = getTelegramWebApp()?.BackButton;
    if (!back) return;
    const visible = Boolean(askTypeDate || toDelete || showGuide || showSettings || editTarget);
    if (!visible) {
      back.hide();
      return;
    }
    const onBack = () => {
      if (showSettings) {
        setShowSettings(false);
        return;
      }
      if (showGuide) {
        setShowGuide(false);
        return;
      }
      if (editTarget) {
        if (!savingEdit) setEditTarget(null);
        return;
      }
      if (toDelete) {
        if (!deleting) setToDelete(null);
        return;
      }
      if (askTypeDate) setAskTypeDate(null);
    };
    back.onClick(onBack);
    back.show();
    return () => {
      back.offClick(onBack);
    };
  }, [askTypeDate, toDelete, deleting, showGuide, showSettings, editTarget, savingEdit]);

  const loadStats = useCallback(async (t: string) => {
    const seq = ++statsSeq.current;
    const { start, end } = rangeFor(t);
    setStatsStatus("loading");
    try {
      const res = await apiFetch(`/api/stats?from=${start}&to=${end}`);
      if (res.status === 401) {
        setSessionExpired(true);
        setStatsStatus("error");
        return;
      }
      if (!res.ok) throw new Error(await responseError(res, "خطا در دریافت آمار"));
      const data = await res.json();
      if (seq !== statsSeq.current) return;
      if (!data || !data.stats || typeof data.stats !== "object") {
        throw new Error("پاسخ آمار نامعتبر است");
      }
      setStats(data.stats);
      setStatsStatus("loaded");
    } catch {
      if (seq !== statsSeq.current) return;
      // خطای آمار نباید جریان کار با تسک‌ها را متوقف کند، ولی وضعیت خطا صریح می‌ماند.
      setStatsStatus("error");
    }
  }, []);

  // هر پاسخ با تاریخ خودش ذخیره می‌شود و فقط آخرین درخواست هر تاریخ معتبر است.
  const loadTasks = useCallback(async (date: string, quiet = false) => {
    const seq = (taskLoadSeq.current[date] ?? 0) + 1;
    taskLoadSeq.current[date] = seq;
    if (!quiet) setDayLoads((prev) => ({ ...prev, [date]: { status: "loading" } }));
    try {
      const res = await apiFetch(`/api/tasks?date=${encodeURIComponent(date)}`);
      if (res.status === 401) {
        setSessionExpired(true);
        throw new Error("نشست تلگرام منقضی شده است");
      }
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
    if (telegramMode && !inTelegram) return;
    if (today) loadStats(today);
  }, [today, loadStats, telegramMode, inTelegram]);

  useEffect(() => {
    if (telegramMode && !inTelegram) return;
    if (selected) loadTasks(selected);
  }, [selected, loadTasks, telegramMode, inTelegram]);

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
      const tz = timezoneRef.current;
      const currentToday = tz && isValidTimeZone(tz) ? todayKeyIn(tz) : todayKey();
      await Promise.all([loadTasks(date, true), loadStats(currentToday)]);
    },
    [loadTasks, loadStats],
  );

  const endMutation = useCallback(() => {
    mutatingRef.current = Math.max(0, mutatingRef.current - 1);
    if (mutatingRef.current === 0 && refreshAfterMutationRef.current) {
      refreshAfterMutationRef.current = false;
      if (selected) void loadTasks(selected, true);
      const tz = timezoneRef.current;
      const currentToday = tz && isValidTimeZone(tz) ? todayKeyIn(tz) : todayKey();
      void loadStats(currentToday);
    }
  }, [loadTasks, loadStats, selected]);

  // بازگشت به تب/فوکوس و activated تلگرام: درخواست‌های هم‌زمان ادغام می‌شوند و
  // اگر mutation در جریان است، خواندن تازه تا پایان آن به تعویق می‌افتد.
  useEffect(() => {
    if (!telegramChecked || !bootstrapped) return;
    if (telegramMode && !inTelegram) return;
    if (!selected || !today) return;

    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      if (mutatingRef.current > 0) {
        refreshAfterMutationRef.current = true;
        return;
      }
      const tz = timezoneRef.current;
      const currentToday = tz && isValidTimeZone(tz) ? todayKeyIn(tz) : todayKey();
      void loadTasks(selected, true);
      void loadStats(currentToday);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    let app: ReturnType<typeof getTelegramWebApp> = null;
    if (telegramMode && inTelegram) {
      app = getTelegramWebApp();
      try {
        app?.onEvent("activated", refresh);
      } catch {
        // ignore
      }
    }
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      if (app) {
        try {
          app.offEvent("activated", refresh);
        } catch {
          // ignore
        }
      }
    };
  }, [telegramChecked, bootstrapped, telegramMode, inTelegram, selected, today, loadTasks, loadStats]);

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

  const saveSettings = useCallback(
    (next: { intensityMode?: IntensityMode; fixedMax?: number }) => {
      settingsChainRef.current = settingsChainRef.current.then(async () => {
        setActionError("");
        try {
          const res = await apiFetch("/api/me", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ settings: next }),
          });
          if (res.status === 401) {
            setSessionExpired(true);
            return;
          }
          if (!res.ok) throw new Error(await responseError(res, "خطا در ذخیره تنظیمات"));
        } catch (err) {
          setActionError(err instanceof Error ? err.message : "خطا در ذخیره تنظیمات");
        }
      });
      return settingsChainRef.current;
    },
    [],
  );

  function changeIntensityMode(mode: IntensityMode) {
    if (mode === intensityMode) return;
    setIntensityMode(mode);
    void saveSettings({ intensityMode: mode });
  }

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
    const sameOperation =
      createOpRef.current &&
      createOpRef.current.title === t &&
      createOpRef.current.date === date &&
      createOpRef.current.type === type;
    const opKey = sameOperation
      ? createOpRef.current!.key
      : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    createOpRef.current = { key: opKey, title: t, date, type };
    mutatingRef.current++;
    try {
      const res = await apiFetch("/api/tasks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": opKey,
        },
        body: JSON.stringify({ title: t, type, date }),
      });
      if (res.status === 401) {
        setSessionExpired(true);
        return;
      }
      if (!res.ok) {
        setError(await responseError(res, "خطا در ایجاد تسک"));
        return;
      }
      createOpRef.current = null;
      setTitle("");
      hapticNotification("success");
      await refreshDay(date);
    } catch {
      setError("خطا در ایجاد تسک");
    } finally {
      endMutation();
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
    mutatingRef.current++;
    try {
      const res = await apiFetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, done: next, version: task.version }),
      });
      if (res.status === 401) {
        setSessionExpired(true);
        throw new Error("نشست تلگرام منقضی شده است");
      }
      if (res.status === 409) {
        const message = await responseError(
          res,
          "این تسک از دستگاه دیگری تغییر کرد؛ تازه شد",
        );
        updateTasksForDate(date, (list) =>
          list.map((x) => (x.id === task.id ? { ...x, done: task.done } : x)),
        );
        adjustStatsDone(date, next ? -1 : 1);
        setActionError(message);
        await refreshDay(date);
        return;
      }
      if (!res.ok) throw new Error(await responseError(res, "خطا در ذخیره تغییر"));
      hapticImpact("light");
      await refreshDay(date);
    } catch (err) {
      updateTasksForDate(date, (list) =>
        list.map((x) => (x.id === task.id ? { ...x, done: task.done } : x)),
      );
      adjustStatsDone(date, next ? -1 : 1);
      setActionError(err instanceof Error ? err.message : "خطا در ذخیره تغییر");
    } finally {
      setTaskPending(task.id, false);
      endMutation();
    }
  }

  async function remove(target: DeleteTarget, scope: "today" | "all") {
    setDeleteError("");
    setDeleting(true);
    mutatingRef.current++;
    try {
      const res = await apiFetch(
        `/api/tasks/${target.task.id}?date=${encodeURIComponent(target.date)}&scope=${scope}`,
        { method: "DELETE" },
      );
      if (res.status === 401) {
        setSessionExpired(true);
        return;
      }
      if (!res.ok) throw new Error(await responseError(res, "خطا در حذف تسک"));
      setToDelete(null);
      hapticImpact("medium");
      updateTasksForDate(target.date, (list) => list.filter((x) => x.id !== target.task.id));
      await refreshDay(target.date);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "خطا در حذف تسک");
    } finally {
      setDeleting(false);
      endMutation();
    }
  }

  async function saveEditTitle(e: React.FormEvent) {
    e.preventDefault();
    const target = editTarget;
    const nextTitle = editTitle.trim();
    if (!target || !nextTitle || savingEdit) return;
    setEditError("");
    setSavingEdit(true);
    mutatingRef.current++;
    try {
      const res = await apiFetch(`/api/tasks/${target.task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: nextTitle }),
      });
      if (res.status === 401) {
        setSessionExpired(true);
        return;
      }
      if (!res.ok) {
        const message = await responseError(res, "خطا در ذخیره عنوان");
        setEditError(message);
        if (res.status === 404) await refreshDay(target.date);
        return;
      }
      updateTasksForDate(target.date, (list) =>
        list.map((x) => (x.id === target.task.id ? { ...x, title: nextTitle } : x)),
      );
      setEditTarget(null);
      hapticNotification("success");
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "خطا در ذخیره عنوان");
    } finally {
      setSavingEdit(false);
      endMutation();
    }
  }

  async function applyDeviceTimezone() {
    const tz = deviceTimezone;
    if (!tz || !isValidTimeZone(tz)) return;
    setActionError("");
    try {
      const res = await apiFetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: tz }),
      });
      if (res.status === 401) {
        setSessionExpired(true);
        return;
      }
      if (!res.ok) throw new Error(await responseError(res, "خطا در ذخیره منطقهٔ زمانی"));
      const data = await res.json().catch(() => null);
      if (typeof data?.user?.timezone === "string" && isValidTimeZone(data.user.timezone)) {
        setAccountTimezone(data.user.timezone);
        timezoneRef.current = data.user.timezone;
      }
      if (typeof data?.today === "string" && isValidDate(data.today)) setToday(data.today);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "خطا در ذخیره منطقهٔ زمانی");
    }
  }

  const summary = useMemo(() => {
    if (!today) return { streak: 0, perfect: 0, activeDays: 0 };
    return summarizeStats(stats, today);
  }, [stats, today]);

  if (!telegramChecked) return null;
  if (telegramMode && !inTelegram) return <TelegramGate botUsername={botUsername} />;
  if (sessionExpired) return <TelegramGate botUsername={botUsername} expired />;
  if (!today || !selected) return null;

  const view = dayLoads[selected];
  const loadedTasks = view?.status === "loaded" ? view.tasks : null;
  const doneCount = loadedTasks ? loadedTasks.filter((t) => t.done).length : 0;
  const pct = loadedTasks && loadedTasks.length ? Math.round((doneCount / loadedTasks.length) * 100) : 0;
  const isToday = selected === today;
  const askDate = askTypeDate;
  const askDailyStart = askDate ? dailyStartDate(askDate, today) : today;
  const tasksSummary =
    loadedTasks && loadedTasks.length
      ? `${fa(doneCount)} از ${fa(loadedTasks.length)} تسک انجام شده (${fa(pct)}٪)`
      : "";

  return (
    <main className="app-shell mx-auto max-w-5xl space-y-4 sm:space-y-6" dir="rtl">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-fg sm:text-2xl">مدیریت تسک‌های روزانه</h1>
          <p className="mt-1 text-sm leading-6 text-fg-muted">برای دیدن تسک‌های هر روز، آن را در تقویم انتخاب کن.</p>
        </div>
        <div className="relative flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            aria-label="راهنمای تسک‌مپ"
            title="راهنما"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-btn-secondary-border bg-btn-secondary px-2.5 text-sm font-semibold text-fg hover:bg-btn-secondary-hover"
          >
            <span className="whitespace-nowrap">راهنما</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            aria-label="تنظیمات"
            aria-haspopup="dialog"
            title="تنظیمات"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-btn-secondary-border bg-btn-secondary px-2.5 text-sm font-semibold text-fg hover:bg-btn-secondary-hover"
          >
            <span className="whitespace-nowrap">تنظیمات</span>
          </button>
          <PwaInstall />
          <ThemeToggle />
        </div>
        <div className="col-span-2 grid grid-cols-3 gap-2 text-center sm:gap-3">
          <Stat label="روزهای متوالی کامل" value={statsStatus === "error" ? "—" : fa(summary.streak)} />
          <Stat label="روزهای کامل" value={statsStatus === "error" ? "—" : fa(summary.perfect)} />
          <Stat label="روزهای فعال" value={statsStatus === "error" ? "—" : fa(summary.activeDays)} />
        </div>
      </header>

      <section id="daily-tasks" className="scroll-mt-4 rounded-md border border-border bg-surface p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold text-fg sm:text-lg [font-kerning:normal] [font-feature-settings:'calt'_1,'liga'_1]">
              <span dir="rtl" className="[unicode-bidi:isolate]">{formatFull(selected).trim()}</span>
              {isToday && (
                <span dir="rtl" className="inline-flex items-center whitespace-nowrap rounded-full border border-accent-border bg-accent-muted px-2 py-0.5 text-xs font-semibold text-accent-fg [unicode-bidi:isolate]">امروز</span>
              )}
            </h2>
            <p className={`mt-1 text-sm leading-5 text-fg-muted ${
              tasksSummary ? "lg:min-h-5" : "hidden lg:block lg:min-h-5"
            }`}>
              {tasksSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={() => selectDate(today)}
            tabIndex={isToday ? -1 : undefined}
            aria-hidden={isToday ? true : undefined}
            className={`min-h-11 rounded-md border border-border px-3 py-1.5 text-sm text-fg hover:bg-surface-muted ${
              isToday ? "invisible hidden lg:block" : ""
            }`}
          >
            برگشت به امروز
          </button>
        </div>

        <div
          aria-hidden={loadedTasks && loadedTasks.length > 0 ? undefined : true}
          className={`mb-3 h-2 overflow-hidden rounded-full bg-inset-track ${
            loadedTasks && loadedTasks.length > 0 ? "" : "hidden lg:block lg:invisible"
          }`}
        >
          <div className="h-full rounded-full bg-btn-primary transition-all" style={{ width: `${pct}%` }} />
        </div>

        {actionError && (
          <p role="alert" className="mb-3 text-sm text-danger-fg">{actionError}</p>
        )}

        <form onSubmit={addTask} className="mb-2 flex flex-col gap-2 sm:mb-3">
          <div className="flex gap-2">
            <input
              ref={titleInputRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              dir="auto"
              aria-label="عنوان تسک جدید"
              placeholder="تسک جدید..."
              className="min-h-11 min-w-0 flex-1 rounded-md border border-border bg-input px-3 py-2 text-right text-base text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30 sm:text-sm"
            />
            <button
              type="submit"
              disabled={!title.trim()}
              className="min-h-11 shrink-0 rounded-md border border-btn-primary-border bg-btn-primary px-3 py-2 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-btn-primary sm:px-4"
            >
              افزودن
            </button>
          </div>
          <p className={`text-xs leading-5 text-fg-muted ${
            selected !== today ? "" : "hidden lg:block lg:min-h-5"
          }`}>
            {selected !== today
              ? selected < today
                ? "این روز گذشته است: تسک تک‌روزه برای همین روز ثبت می‌شود، اما تسک روزانه از امروز شروع می‌شود."
                : "این روز آینده است: تسک تک‌روزه برای همین روز ثبت می‌شود و تسک روزانه از همین روز به بعد تکرار می‌شود."
              : ""}
          </p>
          {error && <p className="text-sm text-danger-fg">{error}</p>}
        </form>

        {view?.status === "loaded" ? (
          view.tasks.length === 0 ? (
            <p className="py-2.5 text-center text-sm text-fg-muted lg:min-h-11">تسکی برای این روز نیست.</p>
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
                        setEditError("");
                        setEditTitle(task.title);
                        setEditTarget({ task, date: selected });
                      }}
                      disabled={pending || deleting || savingEdit}
                      className="min-h-11 min-w-11 shrink-0 rounded-md px-2 py-1 text-sm text-fg-muted hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
                      aria-label={`ویرایش ${task.title}`}
                    >
                      ویرایش
                    </button>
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
          <div className="py-3 text-center">
            <p className="text-sm text-danger-fg">{view.message}</p>
            <button
              onClick={() => loadTasks(selected)}
              className="mt-3 rounded-md border border-border px-3 py-1.5 text-sm text-fg hover:bg-surface-muted"
            >
              تلاش مجدد
            </button>
          </div>
        ) : (
          <p className="py-3 text-center text-sm text-fg-muted lg:min-h-11">در حال بارگذاری...</p>
        )}
      </section>

      <section id="activity-section" className="min-w-0 scroll-mt-4 rounded-md border border-border bg-surface p-3 sm:p-4">
        <div className="mb-2 flex flex-col gap-2 sm:mb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <h2 className="text-sm font-semibold text-fg">نمای کلی فعالیت‌ها</h2>
          <div
            role="group"
            aria-label="مبنای شدت رنگ"
            className="grid w-full grid-cols-2 rounded-full border border-border bg-input p-1 sm:w-auto"
          >
            <button
              type="button"
              aria-pressed={intensityMode === "per-day"}
              onClick={() => changeIntensityMode("per-day")}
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
              onClick={() => changeIntensityMode("fixed")}
              className={`min-h-10 rounded-full px-2 py-1 text-xs font-medium transition-colors sm:px-3 ${
                intensityMode === "fixed"
                  ? "bg-btn-primary text-btn-primary-fg"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              عدد ثابت
            </button>
          </div>
        </div>
        {statsStatus === "error" && (
          <p role="alert" className="mb-2 flex flex-wrap items-center gap-2 text-sm leading-6 text-danger-fg">
            آمار و نقشه به‌روز نشد؛ اعداد ممکن است قدیمی باشند.
            <button
              type="button"
              onClick={() => loadStats(today)}
              className="min-h-9 rounded-md border border-border px-3 py-1 text-xs text-fg hover:bg-surface-muted"
            >
              تلاش مجدد
            </button>
          </p>
        )}
        <Heatmap
          today={today}
          stats={stats}
          selected={selected}
          onSelect={selectFromHeatmap}
          mode={intensityMode}
          fixedMax={fixedMaxValue}
        />
        {deviceTimezone && accountTimezone && deviceTimezone !== accountTimezone && (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs leading-5 text-fg-muted">
            منطقهٔ زمانی دستگاه <span dir="ltr">{deviceTimezone}</span> با منطقهٔ زمانی حساب متفاوت است.
            <button
              type="button"
              onClick={() => void applyDeviceTimezone()}
              className="min-h-9 rounded-md border border-border px-2 py-1 text-xs text-fg hover:bg-surface-muted"
            >
              استفاده از منطقهٔ دستگاه
            </button>
          </p>
        )}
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

      {editTarget && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay task-dialog-overlay"
          onClick={() => {
            if (!savingEdit) setEditTarget(null);
          }}
        >
          <form
            onSubmit={saveEditTitle}
            className="max-h-full w-full max-w-sm overflow-y-auto rounded-md border border-border bg-surface p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-1 font-semibold text-fg">ویرایش عنوان</h3>
            <p className="mb-3 text-xs text-fg-muted">{formatFull(editTarget.date).trim()}</p>
            {editTarget.task.type === "daily" && (
              <p className="mb-3 rounded-md border border-border bg-surface-muted px-3 py-2 text-xs leading-5 text-fg-muted">
                این تسک روزانه است؛ عنوان برای همهٔ روزها عوض می‌شود.
              </p>
            )}
            <input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              maxLength={200}
              dir="auto"
              autoFocus
              aria-label="عنوان جدید تسک"
              className="min-h-11 w-full rounded-md border border-border bg-input px-3 py-2 text-base text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30 sm:text-sm"
            />
            {editError && (
              <p role="alert" className="mt-3 text-sm text-danger-fg">{editError}</p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={!editTitle.trim() || savingEdit}
                className="min-h-11 flex-1 rounded-md border border-btn-primary-border bg-btn-primary px-3 py-2 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingEdit ? "در حال ذخیره..." : "ذخیره"}
              </button>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                disabled={savingEdit}
                className="min-h-11 flex-1 rounded-md border border-border px-3 py-2 text-sm text-fg-muted hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-60"
              >
                انصراف
              </button>
            </div>
          </form>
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

      {showSettings && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay task-dialog-overlay"
          onClick={() => setShowSettings(false)}
        >
          <div
            id="settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-dialog-title"
            className="max-h-full w-full max-w-sm overflow-y-auto rounded-md border border-border bg-surface p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="settings-dialog-title" className="mb-3 text-base font-semibold text-fg">تنظیمات</h3>
            <div className="space-y-2">
              <label className="flex items-center justify-between gap-3 text-sm text-fg-muted">
                <span>حداکثر سبز کامل</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={fixedMax}
                  onChange={(e) => setFixedMax(e.target.value)}
                  onBlur={() => {
                    const parsed = Number(fixedMax);
                    const next = Number.isInteger(parsed) && parsed >= 1 && parsed <= 1_000_000 ? parsed : 1;
                    setFixedMax(String(next));
                    void saveSettings({ fixedMax: next });
                  }}
                  aria-label="عدد حداکثر سبز کامل"
                  className="min-h-11 w-20 rounded-md border border-border bg-input px-2 py-1.5 text-base text-fg outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30 sm:text-sm"
                />
              </label>
              <p className="text-xs leading-5 text-fg-muted">
                این عدد وقتی استفاده می‌شود که مبنای شدت رنگ روی «عدد ثابت» باشد.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="mt-4 w-full rounded-md border border-border px-4 py-2 text-sm text-fg hover:bg-surface-muted"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-overlay task-dialog-overlay"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="max-h-full w-full max-w-md overflow-y-auto rounded-md border border-border bg-surface p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-3 text-base font-semibold text-fg">راهنمای تسک‌مپ</h3>
            <ul className="list-disc space-y-2 pr-5 text-sm leading-6 text-fg-muted">
              <li>تیک زدن هر تسک همان «تایید انجام» است؛ برای برگرداندن، دوباره روی همان دکمه بزن.</li>
              <li>در پیام ربات می‌توانی تسک را تیک بزنی، با تایید درجا حذف کنی، بین روزها جابه‌جا شوی و آمار ببینی.</li>
              <li>افزودن تسک، تقویم و تنظیمات در Mini App است؛ دکمه‌های شیشه‌ای متن نمی‌گیرند.</li>
              <li>هر کاربر دادهٔ جدا دارد. عنوان تسک‌ها از تلگرام عبور می‌کند و روی سرور تسک‌مپ ذخیره می‌شود.</li>
              <li>«امروز» با منطقهٔ زمانی حساب تو محاسبه می‌شود و از دستگاه همگام می‌شود.</li>
              <li>داخل تلگرام نصب PWA نمایش داده نمی‌شود؛ در مرورگر می‌توانی نسخهٔ وب را نصب کنی.</li>
              <li>راهنمای کامل راه‌اندازی، امنیت و حریم خصوصی در مستندات پروژه است.</li>
            </ul>
            <button
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-md border border-border px-4 py-2 text-sm text-fg hover:bg-surface-muted"
            >
              بستن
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

function TelegramGate({
  botUsername,
  expired = false,
}: {
  botUsername?: string | null;
  expired?: boolean;
}) {
  const username = botUsername?.replace(/^@/, "").trim();
  const href = username ? `https://t.me/${encodeURIComponent(username)}` : null;
  return (
    <main className="app-shell mx-auto grid min-h-screen max-w-md place-items-center" dir="rtl">
      <section className="w-full rounded-md border border-border bg-surface p-5 text-center">
        <h1 className="text-lg font-bold text-fg">تسک‌مپ در تلگرام</h1>
        <p className="mt-2 text-sm leading-6 text-fg-muted">
          {expired
            ? "نشست تلگرام منقضی شده است. این صفحه را ببند و دوباره از ربات باز کن."
            : "این برنامه از داخل ربات تلگرام باز می‌شود."}
        </p>
        {!expired && (
          <p className="mt-1 text-sm leading-6 text-fg-muted">
            در چت با ربات، دکمهٔ «باز کردن تسک‌مپ» را بزن یا از منوی ربات استفاده کن.
          </p>
        )}
        {href && (
          <a
            href={href}
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md border border-btn-primary-border bg-btn-primary px-4 text-sm font-semibold text-btn-primary-fg hover:bg-btn-primary-hover"
          >
            باز کردن ربات در تلگرام
          </a>
        )}
      </section>
    </main>
  );
}
