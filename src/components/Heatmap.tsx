"use client";

import { useMemo } from "react";
import { addDays, fa, formatFull, formatMonth, persianMonthId, weekdayIndex } from "@/lib/dates";

export type Stats = Record<string, { total: number; done: number }>;

export const WEEKS = 53;

export function rangeFor(today: string) {
  const start = addDays(today, -weekdayIndex(today) - (WEEKS - 1) * 7);
  const end = addDays(start, WEEKS * 7 - 1);
  return { start, end };
}

function colorFor(s?: { total: number; done: number }) {
  if (!s || s.total === 0) return "var(--hm-0)";
  const p = s.done / s.total;
  if (p === 0) return "var(--hm-1)";
  if (p <= 0.25) return "var(--hm-2)";
  if (p <= 0.5) return "var(--hm-3)";
  if (p <= 0.75) return "var(--hm-4)";
  if (p < 1) return "var(--hm-5)";
  return "var(--hm-6)";
}

const DAY_LABELS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export default function Heatmap({
  today,
  stats,
  selected,
  onSelect,
}: {
  today: string;
  stats: Stats;
  selected: string;
  onSelect: (d: string) => void;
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

  return (
    <div className="overflow-x-auto pb-2" dir="ltr">
      <div className="inline-flex gap-2">
        <div className="flex flex-col gap-[3px] pt-[18px] text-[10px] text-slate-500 dark:text-slate-400">
          {DAY_LABELS.map((l, i) => (
            <div key={i} className="flex h-[14px] items-center">
              {i % 2 === 0 ? l : ""}
            </div>
          ))}
        </div>
        <div>
          <div className="mb-1 flex gap-[3px] text-[10px] text-slate-500 dark:text-slate-400">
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
                  const s = stats[day];
                  const future = day > today;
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
                      className={`h-[14px] w-[14px] rounded-[3px] transition hover:scale-125 focus:outline-none ${
                        selected === day
                          ? "ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900"
                          : day === today
                            ? "ring-1 ring-slate-500"
                            : ""
                      } ${future ? "opacity-50" : ""}`}
                      style={{ backgroundColor: colorFor(s) }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-1 text-[11px] text-slate-500 dark:text-slate-400" dir="rtl">
        <span>کم</span>
        { [0, 1, 2, 3, 4, 5, 6].map((c) => (
          <span key={c} className="h-[12px] w-[12px] rounded-[3px]" style={{ backgroundColor: `var(--hm-${c})` }} />
        ))}
        <span>زیاد</span>
      </div>
    </div>
  );
}
