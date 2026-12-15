"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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

  const [activeDate, setActiveDate] = useState(selected);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    setActiveDate(selected);
  }, [selected]);

  const firstDay = weeks[0][0];
  const lastDay = weeks[WEEKS - 1][6];
  const tabbableDay = activeDate >= firstDay && activeDate <= lastDay ? activeDate : today;

  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, day: string) {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    let target: string | null = null;
    if (e.key === "ArrowLeft") target = addDays(day, -7);
    else if (e.key === "ArrowRight") target = addDays(day, 7);
    else if (e.key === "ArrowUp" && weekdayIndex(day) > 0) target = addDays(day, -1);
    else if (e.key === "ArrowDown" && weekdayIndex(day) < 6) target = addDays(day, 1);
    if (!target || target < firstDay || target > lastDay) return;
    setActiveDate(target);
    cellRefs.current.get(target)?.focus();
  }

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
    <>
      <p id="heatmap-keyboard-help" className="sr-only">
        برای جابه‌جایی بین روزها از کلیدهای جهت استفاده کن و برای انتخاب روز، Enter یا Space را بزن.
      </p>
      <p className="mb-2 text-xs leading-5 text-fg-muted lg:hidden">برای دیدن روزهای قبل، تقویم را به‌صورت افقی بکش.</p>
      <div
        className="activity-scroll max-w-full overflow-x-auto overscroll-x-contain"
        dir="rtl"
        role="region"
        aria-label="تقویم فعالیت، قابل پیمایش افقی"
        aria-describedby="heatmap-keyboard-help"
      >
        <div className="w-max py-1 pr-1" dir="ltr">
          <div className="flex">
            <div className="flex w-[18px] shrink-0 flex-col gap-(--heat-gap) pt-[18px] text-[10px] text-fg-muted" aria-hidden="true">
              {DAY_LABELS.map((label, i) => (
                <div key={i} className="flex h-(--heat-cell) items-center">{i % 2 === 0 ? label : ""}</div>
              ))}
            </div>
            <div>
              <div className="mb-1 flex gap-(--heat-gap) text-[10px] text-fg-muted" aria-hidden="true">
                {monthLabels.map((label, i) => (
                  <div key={i} className="relative h-[14px] w-(--heat-cell)">
                    <span className="absolute left-0 whitespace-nowrap">{label}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-(--heat-gap)">
                {weeks.map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-(--heat-gap)">
                    {week.map((day) => {
                      const future = day > today;
                      const s = stats[day];
                      const pct = s && s.total ? Math.round((s.done / s.total) * 100) : 0;
                      const title = `${formatFull(day)}${
                        s ? ` — ${fa(s.done)} از ${fa(s.total)} (${fa(pct)}٪)` : " — بدون تسک"
                      }`;
                      return (
                        <button
                          key={day}
                          type="button"
                          ref={(el) => {
                            if (el) cellRefs.current.set(day, el);
                            else cellRefs.current.delete(day);
                          }}
                          tabIndex={day === tabbableDay ? 0 : -1}
                          title={title}
                          aria-label={title}
                          aria-pressed={selected === day}
                          aria-current={day === today ? "date" : undefined}
                          onFocus={() => setActiveDate(day)}
                          onKeyDown={(e) => handleKeyDown(e, day)}
                          onClick={() => onSelect(day)}
                          className={`heat-cell relative size-(--heat-cell) rounded-[3px] border ${
                            selected === day ? "border-accent ring-1 ring-accent" : day === today ? "border-accent" : "border-transparent"
                          } ${future && day !== selected ? "opacity-50" : ""}`}
                          style={{ backgroundColor: colorFor(s, mode, fixedMax), boxShadow: selected === day ? undefined : "var(--heat-shadow)" }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-1 flex gap-(--heat-gap) pl-[18px] text-[10px] text-fg-muted" aria-hidden="true">
            {yearLabels.map((label, i) => (
              <div key={i} className="relative h-[14px] w-(--heat-cell)">
                <span className="absolute left-0 whitespace-nowrap">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1 text-[11px] text-fg-muted" dir="rtl">
        <span>کم</span>
        {[0, 1, 2, 3, 4].map((c) => (
          <span key={c} className="size-[14px] rounded-[2px]" style={{ backgroundColor: `var(--heat-${c})`, boxShadow: "var(--heat-shadow)" }} />
        ))}
        <span>زیاد</span>
      </div>
    </>
  );
}
