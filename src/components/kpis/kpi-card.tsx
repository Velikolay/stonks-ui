"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatChange, formatKpi } from "@/lib/format-kpi";
import type { Granularity, KpiValue } from "@/lib/services/kpis";
import { KpiChart } from "./kpi-chart";
import {
  chartForm,
  KpiGroup,
  periodsOf,
  ViewSeries,
  yearEarlier,
} from "./kpi-model";
import { useChartTheme } from "./kpi-theme";

interface KpiCardProps {
  group: KpiGroup;
  granularity: Granularity;
  /** Periods before this fiscal year are left out; null shows them all. */
  fromFiscalYear: number | null;
  /** The axis to open on where the KPI is cut by it, as `?cut=` asks. */
  initialCut?: string | null;
}

const SECONDARY = "text-slate-600 dark:text-slate-400";

function SourceLink({ value }: { value: KpiValue }) {
  return (
    <a
      href={value.source_link}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-sm font-medium text-slate-900 underline underline-offset-2 hover:no-underline dark:text-slate-100"
    >
      Open source
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}

/** The value of one series at the selected period, with where it is printed. */
function SourceRow({
  series,
  value,
  unit,
  color,
  showName,
}: {
  series: ViewSeries;
  value: KpiValue;
  unit: string;
  color: string;
  showName: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {showName && (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <span
              className="inline-block h-2.5 w-2.5 rounded-[2px]"
              style={{ background: color }}
              aria-hidden
            />
            {series.name}
          </span>
        )}
        <span className="text-sm font-semibold tabular-nums">
          {formatKpi(value.value, unit)}
        </span>
        <span className={cn("text-xs", SECONDARY)}>{value.source_type}</span>
        <SourceLink value={value} />
      </div>
      <p
        className={cn(
          "break-words rounded bg-slate-50 px-2 py-1 font-mono text-xs dark:bg-slate-900",
          SECONDARY
        )}
      >
        {value.source_quote}
      </p>
    </div>
  );
}

export function KpiCard({
  group,
  granularity,
  fromFiscalYear,
  initialCut,
}: KpiCardProps) {
  const theme = useChartTheme();
  const [viewId, setViewId] = useState(
    group.views.find(v => v.id === initialCut)?.id ??
      group.views[0]?.id ??
      "total"
  );
  const [selectedOrder, setSelectedOrder] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const view = group.views.find(v => v.id === viewId) ?? group.views[0];
  const form = chartForm(group.aggregation, view);
  const periods = useMemo(
    () => periodsOf(view, granularity, fromFiscalYear),
    [view, granularity, fromFiscalYear]
  );
  const latest = periods[periods.length - 1] ?? null;

  // A period that left the range, or another granularity's, is not selected.
  useEffect(() => {
    if (
      selectedOrder !== null &&
      !periods.some(p => p.order === selectedOrder)
    ) {
      setSelectedOrder(null);
    }
  }, [periods, selectedOrder]);

  if (!latest) return null;
  const selected = periods.find(p => p.order === selectedOrder) ?? latest;

  // The headline is the KPI's total; a KPI reported only by member has none.
  const total = group.views.find(v => v.id === "total")?.series[0];
  const headline = total?.values.get(latest.order);
  const before = total?.values.get(yearEarlier(latest, granularity));
  const beforeLabel = periods.find(
    p => p.order === yearEarlier(latest, granularity)
  )?.label;
  const change =
    headline && before
      ? formatChange(headline.value, before.value, group.unit)
      : null;

  const reporting = view.series.filter(s => s.values.has(selected.order));

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base font-medium">
              {group.label}
            </CardTitle>
            {group.halfYearly && (
              <p className={cn("mt-0.5 text-xs", SECONDARY)}>
                Published twice a year
              </p>
            )}
            {headline && (
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
                <span className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {formatKpi(headline.value, group.unit)}
                </span>
                <span className={cn("text-sm", SECONDARY)}>
                  {latest.label}
                  {change && beforeLabel
                    ? ` · ${change} vs ${beforeLabel}`
                    : ""}
                </span>
              </div>
            )}
          </div>
          {group.views.length > 1 && (
            <div
              className="flex shrink-0 rounded-md border border-slate-200 p-0.5 dark:border-slate-700"
              role="group"
              aria-label={`${group.label} view`}
            >
              {group.views.map(v => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setViewId(v.id)}
                  aria-pressed={v.id === view.id}
                  className={cn(
                    "rounded px-2 py-1 text-xs",
                    v.id === view.id
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                      : SECONDARY
                  )}
                >
                  {v.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {view.series.length > 1 && (
          <ul
            className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", SECONDARY)}
          >
            {view.series.map(s => (
              <li key={s.name} className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-block",
                    form === "lines"
                      ? "h-0.5 w-3 rounded-full"
                      : "h-2.5 w-2.5 rounded-[2px]"
                  )}
                  style={{
                    background: theme.series[s.slot % theme.series.length],
                  }}
                  aria-hidden
                />
                {s.name}
              </li>
            ))}
          </ul>
        )}

        {showTable ? (
          <div className="max-h-[220px] overflow-auto">
            <table className="w-full text-sm">
              <thead className={cn("text-left text-xs", SECONDARY)}>
                <tr>
                  <th className="py-1 pr-3 font-medium">Period</th>
                  {view.series.map(s => (
                    <th
                      key={s.name}
                      className="py-1 pr-3 text-right font-medium"
                    >
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...periods].reverse().map(period => (
                  <tr
                    key={period.order}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="py-1 pr-3">
                      <button
                        type="button"
                        className="underline-offset-2 hover:underline"
                        onClick={() => setSelectedOrder(period.order)}
                      >
                        {period.label}
                      </button>
                    </td>
                    {view.series.map(s => {
                      const value = s.values.get(period.order);
                      return (
                        <td key={s.name} className="py-1 pr-3 text-right">
                          {value ? formatKpi(value.value, group.unit) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <KpiChart
            form={form}
            periods={periods}
            series={view.series}
            unit={group.unit}
            theme={theme}
            selectedOrder={selected.order}
            onSelect={setSelectedOrder}
          />
        )}

        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Source for {selected.label}
            </h4>
            <button
              type="button"
              onClick={() => setShowTable(show => !show)}
              className={cn("text-xs underline underline-offset-2", SECONDARY)}
            >
              {showTable ? "Show chart" : "Show table"}
            </button>
          </div>
          {reporting.length ? (
            reporting.map(s => (
              <SourceRow
                key={s.name}
                series={s}
                value={s.values.get(selected.order) as KpiValue}
                unit={group.unit}
                color={theme.series[s.slot % theme.series.length]}
                showName={view.series.length > 1}
              />
            ))
          ) : (
            <p className={cn("text-sm", SECONDARY)}>
              Nothing reported for this period.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
