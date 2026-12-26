"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { CompanyNav } from "@/components/company-nav";
import { useChartTheme } from "@/components/kpis/kpi-theme";
import { cn } from "@/lib/utils";
import {
  LatestPrice,
  PRICE_RANGES,
  PriceAdjustment,
  PriceEvent,
  PriceEventKind,
  PriceRange,
  PriceSeries,
  PricesService,
} from "@/lib/services/prices";
import { PriceChart } from "./price-chart";
import { kindColor } from "./price-chart-option";
import {
  ADJUSTMENT_NAMES,
  DEFAULT_EVENT_KINDS,
  EVENT_KINDS,
  EVENT_NAMES,
  INTERVAL_NAMES,
  PriceForm,
  PriceView,
  dayLabel,
  formatChange,
  formatPrice,
  rangeChange,
  readView,
  splitInside,
  writeView,
} from "./price-model";

const RANGE_LABELS: Record<PriceRange, string> = {
  "1w": "1W",
  "1m": "1M",
  "3m": "3M",
  "6m": "6M",
  ytd: "YTD",
  "1y": "1Y",
  "5y": "5Y",
  all: "All",
};

/** What the change over the window is called after its figure. */
const RANGE_SPANS: Record<PriceRange, string> = {
  "1w": "over 1 week",
  "1m": "over 1 month",
  "3m": "over 3 months",
  "6m": "over 6 months",
  ytd: "this year",
  "1y": "over 1 year",
  "5y": "over 5 years",
  all: "over all history",
};

const ADJUSTMENT_NOTES: Record<PriceAdjustment, string> = {
  split: "On today's share count, so a split leaves no step.",
  total:
    "Dividends reinvested as well, so the change is the total return to a holder.",
  none: "As traded on the day: a split shows as a step in the price.",
};

/** One empty list, so the chart's memo holds while the events load. */
const NO_EVENTS: PriceEvent[] = [];

/** Keep the view in the URL, so it can be linked to. */
function writeUrl(view: PriceView) {
  const query = writeView(window.location.search, view);
  window.history.replaceState(
    window.history.state,
    "",
    query ? `${window.location.pathname}?${query}` : window.location.pathname
  );
}

function changeClass(change: number): string {
  if (change > 0) return "text-emerald-700 dark:text-emerald-400";
  if (change < 0) return "text-red-700 dark:text-red-400";
  return "text-slate-600 dark:text-slate-400";
}

export function PricesPage({ ticker }: { ticker: string }) {
  const theme = useChartTheme();
  const searchParams = useSearchParams();
  const [view, setView] = useState<PriceView>(() =>
    readView(searchParams.toString())
  );
  const [series, setSeries] = useState<PriceSeries | null>(null);
  const [latest, setLatest] = useState<LatestPrice | null>(null);
  // Null until they load, and where they failed: the splits are not known.
  const [events, setEvents] = useState<PriceEvent[] | null>(null);
  const [kinds, setKinds] = useState<ReadonlySet<PriceEventKind>>(
    () => new Set(DEFAULT_EVENT_KINDS)
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const update = (next: PriceView) => {
    setView(next);
    writeUrl(next);
  };

  useEffect(() => {
    let cancelled = false;
    // Another company's quote and markers are never shown while this one's load.
    setLatest(null);
    setEvents(null);
    setSeries(null);
    PricesService.getLatest([ticker])
      .then(data => {
        if (!cancelled) setLatest(data[0] ?? null);
      })
      .catch(() => {
        if (!cancelled) setLatest(null);
      });
    PricesService.getEvents(ticker)
      .then(data => {
        if (!cancelled) setEvents(data);
      })
      .catch(() => {
        if (!cancelled) setEvents(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker]);

  const { range, start, end, adjustment } = view;
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    PricesService.getPrices({
      ticker,
      range,
      start: start ?? undefined,
      end: end ?? undefined,
      adjustment,
    })
      .then(data => {
        if (!cancelled) setSeries(data);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setSeries(null);
        setError(e instanceof Error ? e.message : "Failed to load prices");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, range, start, end, adjustment]);

  const custom = view.start !== null || view.end !== null;
  // As traded, a split inside the window is most of the change: none is
  // shown, as the KPI cards show none across a split, nor while the splits
  // are not known (the events still loading, or failed).
  const asTraded = series?.adjustment === "none";
  const acrossSplit =
    asTraded && events !== null && splitInside(series, events);
  const change =
    series && !(asTraded && (events === null || acrossSplit))
      ? rangeChange(series)
      : null;
  const currency = series?.currency ?? latest?.currency ?? null;

  const toggleKind = (kind: PriceEventKind) =>
    setKinds(previous => {
      const next = new Set(previous);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="mb-2 text-3xl font-bold text-slate-900 dark:text-slate-100">
              {ticker} Prices
            </h1>
            <p className="text-slate-600 dark:text-slate-400">
              Daily share prices, with the company&apos;s results, filings,
              splits and dividends marked.
            </p>
          </div>
          <CompanyNav ticker={ticker} current="prices" />
        </div>

        {latest && (
          <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-3xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatPrice(latest.close, latest.currency)}
            </span>
            {latest.change !== null && latest.change_percent !== null && (
              <span
                className={cn(
                  "text-lg font-medium tabular-nums",
                  changeClass(latest.change)
                )}
              >
                {formatChange(
                  latest.change,
                  latest.change_percent,
                  latest.currency
                )}
              </span>
            )}
            <span className="text-sm text-slate-600 dark:text-slate-400">
              {latest.provisional ? "Intraday, " : "Close of "}
              {dayLabel(latest.date)}
              {series && ` · ${series.exchange}`}
              {latest.currency && ` · ${latest.currency}`}
            </span>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Segmented
            label="Range"
            options={PRICE_RANGES.map(value => ({
              value,
              label: RANGE_LABELS[value],
            }))}
            value={custom ? null : view.range}
            onChange={value =>
              update({ ...view, range: value, start: null, end: null })
            }
          />
          <div
            className={cn(
              "flex items-center gap-1 rounded-md border p-0.5 text-sm",
              custom
                ? "border-slate-900 dark:border-slate-100"
                : "border-slate-200 dark:border-slate-700"
            )}
            role="group"
            aria-label="Custom range"
          >
            <input
              type="date"
              aria-label="From"
              className="rounded bg-transparent px-2 py-1 text-slate-700 dark:text-slate-300 dark:[color-scheme:dark]"
              value={view.start ?? series?.start ?? ""}
              onChange={e => update({ ...view, start: e.target.value || null })}
            />
            <span className="text-slate-400">–</span>
            <input
              type="date"
              aria-label="To"
              className="rounded bg-transparent px-2 py-1 text-slate-700 dark:text-slate-300 dark:[color-scheme:dark]"
              value={view.end ?? series?.end ?? ""}
              onChange={e => {
                const end = e.target.value || null;
                // A start left open would be the listing's first day, not
                // the preset's start the From box shows: keep that one.
                const start = end
                  ? (view.start ?? series?.start ?? null)
                  : view.start;
                update({ ...view, start, end });
              }}
            />
          </div>
          <Segmented
            label="Basis"
            options={(["split", "total", "none"] as PriceAdjustment[]).map(
              value => ({ value, label: ADJUSTMENT_NAMES[value] })
            )}
            value={view.adjustment}
            onChange={value => update({ ...view, adjustment: value })}
          />
          <Segmented
            label="Chart"
            options={[
              { value: "line" as PriceForm, label: "Line" },
              { value: "candles" as PriceForm, label: "Candles" },
            ]}
            value={view.form}
            onChange={value => update({ ...view, form: value })}
          />
          <div className="flex items-center gap-2">
            <Switch
              id="prices-log-scale"
              checked={view.log}
              onCheckedChange={log => update({ ...view, log })}
            />
            <Label htmlFor="prices-log-scale" className="cursor-pointer">
              Log scale
            </Label>
          </div>
        </div>

        {error && (
          <Card className="mb-6 border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950">
            <CardContent className="pt-6">
              <p className="text-red-600 dark:text-red-400">{error}</p>
            </CardContent>
          </Card>
        )}

        {series && (
          <Card className={cn(loading && "opacity-60")}>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  {change && (
                    <p className="text-sm">
                      <span
                        className={cn(
                          "font-medium tabular-nums",
                          changeClass(change.change)
                        )}
                      >
                        {formatChange(change.change, change.percent, currency)}
                      </span>{" "}
                      <span className="text-slate-600 dark:text-slate-400">
                        {custom
                          ? `from ${dayLabel(series.start)} to ${dayLabel(series.end)}`
                          : RANGE_SPANS[view.range]}
                        {series.adjustment === "total" && ", total return"}
                      </span>
                    </p>
                  )}
                  {acrossSplit && (
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      A split falls in this window: as traded, the change across
                      it would be the split&apos;s. Split-adjusted prices show
                      the change.
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {ADJUSTMENT_NAMES[series.adjustment]} ·{" "}
                    {INTERVAL_NAMES[series.interval]} bars ·{" "}
                    {dayLabel(series.start)} to {dayLabel(series.end)} ·{" "}
                    {ADJUSTMENT_NOTES[series.adjustment]}
                  </p>
                  {series.ticker !== series.requested && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {series.requested} has no prices of its own; this is{" "}
                      {series.ticker}, the company&apos;s priced listing.
                    </p>
                  )}
                </div>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Markers"
                >
                  {EVENT_KINDS.map(kind => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => toggleKind(kind)}
                      aria-pressed={kinds.has(kind)}
                      className={cn(
                        "flex items-center gap-1.5 rounded border px-2 py-1 text-xs",
                        kinds.has(kind)
                          ? "border-slate-300 text-slate-700 dark:border-slate-600 dark:text-slate-200"
                          : "border-slate-200 text-slate-400 dark:border-slate-800 dark:text-slate-500"
                      )}
                    >
                      <span
                        aria-hidden
                        className="inline-block h-2 w-2 rounded-sm"
                        style={{
                          background: kinds.has(kind)
                            ? kindColor(theme, kind)
                            : theme.axis,
                        }}
                      />
                      {EVENT_NAMES[kind]}
                    </button>
                  ))}
                </div>
              </div>
              {series.bars.length ? (
                <PriceChart
                  series={series}
                  events={events ?? NO_EVENTS}
                  kinds={kinds}
                  form={view.form}
                  log={view.log}
                  theme={theme}
                />
              ) : (
                <p className="py-12 text-center text-sm text-slate-600 dark:text-slate-400">
                  No trading days in this range.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {!series && loading && !error && (
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-center py-8">
                <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-slate-900 dark:border-slate-100"></div>
                <span className="ml-2 text-slate-600 dark:text-slate-400">
                  Loading...
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
