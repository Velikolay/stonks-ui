"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import { fiscalLabel } from "@/lib/fiscal-period";
import { cn } from "@/lib/utils";
import {
  RatiosService,
  type RatioBasis,
  type RatioInputRow,
  type RatioValue,
} from "@/lib/services/ratios";
import { pointLabel, RatioChart } from "./ratio-chart";
import {
  type CardSpec,
  currencySymbol,
  drawnAsBars,
  formatRatio,
  formatRatioChange,
  GRANULARITY_NAMES,
  periodOfOrder,
  periodOrder,
  pointsOf,
  yearBefore,
} from "./ratio-model";

const SECONDARY = "text-slate-600 dark:text-slate-400";

export const BASIS_NAMES: Record<RatioBasis, string> = {
  restated: "Restated",
  original: "As first printed",
};

interface RatioCardProps {
  ticker: string;
  spec: CardSpec;
  basis: RatioBasis;
  /** Periods before this fiscal year are left out; null shows them all. */
  fromFiscalYear: number | null;
  theme: ChartTheme;
}

/**
 * An input's figure by its unit: an amount compact with its currency
 * ($416.16B), a per-share figure in full ($8.97, NT$2,905.93), a count
 * compact (14.94B shares), a percent in percent points (12.59%). Against an
 * API that sends no unit, a figure in a currency under a thousand is read as
 * per share (a close, an EPS).
 */
export function formatInput(
  value: number,
  currency: string | null,
  unit?: RatioInputRow["unit"]
): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (unit === "percent") {
    return `${sign}${abs.toFixed(2)}%`;
  }
  const symbol = currency ? currencySymbol(currency) : "";
  const perShare = unit
    ? unit === "per_share"
    : Boolean(currency) && abs < 1000;
  if (perShare) {
    return `${sign}${symbol}${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  const compact = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: abs >= 1e3 ? 2 : 0,
  }).format(abs);
  return `${sign}${unit === "currency" || (!unit && currency) ? symbol : ""}${compact}`;
}

/** "TTM to Q4 FY26", "Q4 FY25", "FY2026": the span an input row was read at. */
function inputPeriod(row: RatioInputRow): string {
  const fiscal = fiscalLabel(row.fiscal_year, row.fiscal_quarter || null);
  return row.granularity === "ttm" ? `TTM to ${fiscal}` : fiscal;
}

const SOURCE_NAMES: Record<string, string> = {
  statement: "Statements",
  kpi: "KPI",
  calculated: "Calculated",
  price: "Price",
  reprint: "Reprint",
};

function InputRow({ row }: { row: RatioInputRow }) {
  const link = row.source_link || row.source_url;
  return (
    <li className="space-y-0.5 py-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm">
          {row.label}{" "}
          <span className={cn("text-xs", SECONDARY)}>{inputPeriod(row)}</span>
        </span>
        <span className="text-sm font-semibold tabular-nums">
          {formatInput(row.value, row.currency, row.unit)}
          {row.approximate && (
            <span className={cn("ml-1 text-xs font-normal", SECONDARY)}>
              approximate
            </span>
          )}
        </span>
      </div>
      <div
        className={cn("flex flex-wrap items-center gap-x-3 text-xs", SECONDARY)}
      >
        <span>{SOURCE_NAMES[row.source] ?? row.source}</span>
        {row.source_quote && (
          <span
            className="line-clamp-1 min-w-0 flex-1"
            title={row.source_quote}
          >
            {row.source_quote}
          </span>
        )}
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-slate-900 underline underline-offset-2 hover:no-underline dark:text-slate-100"
          >
            Source
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        )}
      </div>
    </li>
  );
}

/**
 * A ratio as a card: its latest value and the change over a year, its
 * periods drawn, and for the period picked the two figures it divides and
 * every input row it read, each with its document.
 */
export function RatioCard({
  ticker,
  spec,
  basis,
  fromFiscalYear,
  theme,
}: RatioCardProps) {
  const { definition, granularity, series } = spec;
  const points = useMemo(
    () => (series ? pointsOf(series, basis, fromFiscalYear) : []),
    [series, basis, fromFiscalYear]
  );
  const latest = points[points.length - 1] ?? null;
  const [picked, setPicked] = useState<number | null>(null);
  // The input rows are asked for only once a reader opens them, or picks a
  // period on the chart: a page of 50 cards asks for none on load.
  const [open, setOpen] = useState(false);
  // A pick outside the range shown falls back to the latest period.
  const selected =
    picked !== null && points.some(p => p.order === picked)
      ? picked
      : (latest?.order ?? null);
  const point = points.find(p => p.order === selected) ?? null;
  const before = point
    ? points.find(p => p.order === yearBefore(point.order, granularity))
    : undefined;
  const change =
    point && before
      ? formatRatioChange(point.value, before.value, definition.unit)
      : null;

  // The figures behind the period picked, asked for when it is picked.
  const cache = useRef(new Map<string, RatioValue | null>());
  // Undefined while it loads; null where the API has no row for the period.
  const [components, setComponents] = useState<RatioValue | null | undefined>(
    undefined
  );
  const [componentsError, setComponentsError] = useState<string | null>(null);
  useEffect(() => {
    if (selected === null || !open) return;
    const { fiscalYear } = periodOfOrder(selected, granularity);
    const key = `${basis}:${selected}`;
    const known = cache.current.get(key);
    if (known !== undefined) {
      setComponents(known);
      setComponentsError(null);
      return;
    }
    let cancelled = false;
    setComponents(undefined);
    setComponentsError(null);
    RatiosService.getPeriods({
      ticker,
      granularity,
      ratios: [definition.key],
      basis,
      components: true,
      fromFiscalYear: fiscalYear,
      toFiscalYear: fiscalYear,
    })
      .then(list => {
        const value =
          list[0]?.values.find(
            v => periodOrder(v.fiscal_year, v.fiscal_quarter) === selected
          ) ?? null;
        cache.current.set(key, value);
        if (!cancelled) setComponents(value);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setComponentsError(
            e instanceof Error ? e.message : "Failed to load the figures"
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, definition.key, granularity, basis, selected, open]);

  const otherBasis: RatioBasis = basis === "restated" ? "original" : "restated";

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <div>
            <CardTitle className="text-base">{definition.label}</CardTitle>
            <p className={cn("text-xs", SECONDARY)}>
              {GRANULARITY_NAMES[granularity]} ·{" "}
              <span className="font-mono">{definition.formula}</span>
            </p>
          </div>
          {point && (
            <div className="ml-auto text-right">
              <div className="text-xl font-semibold tabular-nums">
                {formatRatio(point.value, definition.unit, point.currency)}
              </div>
              <div className={cn("text-xs", SECONDARY)}>
                {pointLabel(point, granularity)}
                {change && before && (
                  <>
                    {" · "}
                    {change} vs{" "}
                    {fiscalLabel(
                      before.fiscalYear,
                      before.fiscalQuarter || null
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <RatioChart
          points={points}
          granularity={granularity}
          unit={definition.unit}
          bars={drawnAsBars(definition)}
          theme={theme}
          otherBasisName={BASIS_NAMES[otherBasis]}
          selectedOrder={selected}
          onSelect={order => {
            setPicked(order);
            setOpen(true);
          }}
        />
        {point && (
          <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-sm font-medium">
                {pointLabel(point, granularity)}
              </span>
              <span className={cn("text-xs", SECONDARY)}>
                {[
                  point.other !== null
                    ? `${BASIS_NAMES[otherBasis]}: ${formatRatio(point.other, definition.unit, point.currency)}`
                    : "",
                  point.approximate
                    ? "approximate: shares outstanding from the weighted average count"
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              className={cn(
                "mt-1 text-xs underline underline-offset-2 hover:no-underline",
                SECONDARY
              )}
            >
              {open
                ? "Hide its inputs"
                : `Show its ${definition.inputs.length === 1 ? "input" : `${definition.inputs.length} inputs`} and their sources`}
            </button>
            {open && componentsError && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {componentsError}
              </p>
            )}
            {open && components?.inputs && (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {components.inputs.map((row, index) => (
                  <InputRow
                    key={`${row.input}:${row.fiscal_year}:${row.fiscal_quarter}:${row.granularity}:${index}`}
                    row={row}
                  />
                ))}
              </ul>
            )}
            {open && components === undefined && !componentsError && (
              <p className={cn("mt-1 text-xs", SECONDARY)}>
                Loading its figures…
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
