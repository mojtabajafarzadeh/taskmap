"use client";

import { useMemo } from "react";
import { addDays, fa, formatFull, formatMonth, persianMonthId, persianYearId, weekdayIndex } from "@/lib/dates";

export type Stats = Record<string, { total: number; done: number }>;

export const WEEKS = 53;

export function rangeFor(today: string) {
  const start = addDays(today, -weekdayIndex(today) - (WEEKS - 1) * 7);
  const end = addDays(start, WEEKS * 7 - 1);
  return { start, end };
}

export type IntensityMode = "per-day" | "fixed";

function levelFor(ratio: number) {
  if (ratio <= 0) return "var(--heat-0)";
  if (ratio <= 0.25) return "var(--heat-1)";
  if (ratio <= 0.5) return "var(--heat-2)";
  if (ratio < 1) return "var(--heat-3)";
  return "var(--heat-4)";
}

function colorFor(
  s: { total: number; done: number } | undefined,
  mode: IntensityMode,
  fixedMax: number,
) {
  // Exactly 5 GitHub levels, keyed on completed tasks only: a day with
  // tasks but none done stays at the empty level (heat-0), so the map
  // never looks green before anything is checked off.
  // "per-day": the day's own task count is the full-green mark.
  // "fixed": a user-entered count is the full-green mark for every day.
  if (!s || s.done === 0) return "var(--heat-0)";
  const ratio = mode === "fixed" ? s.done / fixedMax : s.done / s.total;
  return levelFor(ratio);
}

const DAY_LABELS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export default function Heatmap({
  today,
  stats,
  selected,
  onSelect,
  mode = "per-day",
  fixedMax = 1,
}: {
  today: string;
  stats: Stats;
  selected: string;
  onSelect: (d: string) => void;
  mode?: IntensityMode;
  fixedMax?: number;
}) {
  const weeks = useMemo(() => {
    const { start } = rangeFor(today);
    return Array.from({ length: WEEKS }, (_, w) =>
      Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)),
    );
  }, [today]);

  const monthLabels = weeks.map((week, i) => {
    const id = persianMonthId(week[0]);
    const prev = i > 0 ? persianMonthId(weeks[i - 1][0]) : null;
    return id !== prev ? formatMonth(week[0]) : "";
  });

  // برچسب سال در میانه سالِ خودش می‌نشیند: اولین هفته‌ای که سال جدید در آن
  // دیده می‌شود، یک برچسب خالی می‌گیرد تا هفته‌های آن سال کامل شوند و بعد
  // وسط بازه سال، عدد همان سال نمایش داده شود (بدون جداکننده هزارگان).
  const yearOfWeek = weeks.map((week) => persianYearId(week[0]));
  const yearLabels: string[] = yearOfWeek.map(() => "");
  yearOfWeek.forEach((id, i) => {
    if (i > 0 && yearOfWeek[i - 1] === id) return;
    let count = 0;
    for (let j = i; j < yearOfWeek.length && yearOfWeek[j] === id; j++) count++;
    yearLabels[i + Math.floor(count / 2)] = fa(Number(id), false);
  });

  return (
    <div className="overflow-x-auto pb-2" dir="ltr">
      <div className="inline-flex gap-2">
        <div className="flex flex-col gap-[3px] pt-[18px] text-[10px] text-fg-muted">
          {DAY_LABELS.map((l, i) => (
            <div key={i} className="flex h-[14px] items-center">
              {i % 2 === 0 ? l : ""}
            </div>
          ))}
        </div>
        <div>
          <div className="mb-1 flex gap-[3px] text-[10px] text-fg-muted">
            {monthLabels.map((l, i) => (
              <div key={i} className="relative h-[14px] w-[14px]">
                <span className="absolute left-0 whitespace-nowrap">{l}</span>
              </div>
            ))}
          </div>
          <div className="flex gap-[3px]">
            {weeks.map((week, wi) => (
              <div key={wi} className="flex flex-col gap-[3px]">
                {week.map((day) => {
                  const future = day > today;
                  // آینده‌ای که چیزی در آن تیک نخورده خالی می‌ماند (تسک‌های
                  // روزانه در آمار آن روز شمرده می‌شوند و سلول را سبزِ کاذب
                  // می‌کردند)؛ اما اگر برای روزی در آینده تسکی تیک خورده
                  // باشد، همان آمار نمایش داده می‌شود و سلول سبز می‌شود.
                  const raw = stats[day];
                  const s = future && (!raw || raw.done === 0) ? undefined : raw;
                  const pct = s && s.total ? Math.round((s.done / s.total) * 100) : 0;
                  const title = `${formatFull(day)}${
                    s ? ` — ${fa(s.done)} از ${fa(s.total)} (${fa(pct)}٪)` : " — بدون تسک"
                  }`;
                  return (
                    <button
                      key={day}
                      type="button"
                      title={title}
                      aria-label={title}
                      onClick={() => onSelect(day)}
                      className={`h-[14px] w-[14px] rounded-[2px] transition hover:scale-125 focus:outline-none hover:ring-1 hover:ring-fg-muted ${
                        selected === day || day === today
                          ? "ring-2 ring-accent ring-offset-1 ring-offset-surface"
                          : ""
                      } ${future ? "opacity-50" : ""}`}
                      style={{ backgroundColor: colorFor(s, mode, fixedMax), boxShadow: "var(--heat-shadow)" }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-1 flex text-[10px] text-fg-muted" aria-hidden="true">
        <div className="w-[18px] shrink-0" />
        <div className="flex gap-[3px]">
          {yearLabels.map((l, i) => (
            <div key={i} className="relative h-[14px] w-[14px]">
              <span className="absolute left-0 whitespace-nowrap">{l}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-1 text-[11px] text-fg-muted" dir="rtl">
        <span>کم</span>
        { [0, 1, 2, 3, 4].map((c) => (
          <span key={c} className="h-[14px] w-[14px] rounded-[2px]" style={{ backgroundColor: `var(--heat-${c})`, boxShadow: "var(--heat-shadow)" }} />
        ))}
        <span>زیاد</span>
      </div>
    </div>
  );
}
