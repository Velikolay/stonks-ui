"use client";

import { cn } from "@/lib/utils";

/** A row of buttons of which one is on: the pages' filters. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  /** Null when none is on (a custom range beside the presets). */
  value: T | null;
  onChange: (value: T) => void;
}) {
  return (
    <div
      className="flex rounded-md border border-slate-200 p-0.5 dark:border-slate-700"
      role="group"
      aria-label={label}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={option.value === value}
          className={cn(
            "rounded px-3 py-1.5 text-sm",
            option.value === value
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
              : "text-slate-600 dark:text-slate-400"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
