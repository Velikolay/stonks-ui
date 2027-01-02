"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CompanyNav } from "@/components/company-nav";
import { useChartTheme } from "@/components/kpis/kpi-theme";
import { dayLabel } from "@/components/prices/price-model";
import { fiscalLabel } from "@/lib/fiscal-period";
import { cn } from "@/lib/utils";
import { PRICE_RANGES, type PriceRange } from "@/lib/services/prices";
import {
  RatiosService,
  type DailyBasis,
  type DailyRatios,
  type LatestRatios,
  type RatioBasis,
  type RatioDefinition,
  type RatioGranularity,
  type RatioSeries,
} from "@/lib/services/ratios";
import { BASIS_NAMES, RatioCard } from "./ratio-card";
import {
  approximateFigures,
  axisBounds,
  COUNTERPARTS,
  formatRatio,
  fromYear,
  latestYearOf,
  percentileText,
  readView,
  type RatiosView,
  sectionsOf,
  type Timeline,
  TIMELINE_NAMES,
  writeView,
  YEAR_RANGES,
} from "./ratio-model";
import { ValuationChart } from "./valuation-chart";

const SECONDARY = "text-slate-600 dark:text-slate-400";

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

const DAILY_BASIS_NAMES: Record<DailyBasis, string> = {
  as_known: "As known",
  restated: "Restated",
};

const DAILY_BASIS_NOTES: Record<DailyBasis, string> = {
  as_known:
    "Each day divides by the figures published by then; a restatement counts from the day it was filed.",
  restated:
    "Each day divides by the figures as the statements show them now, restatements read back, as most providers' charts do.",
};

const BASIS_NOTES: Record<RatioBasis, string> = {
  restated: "Figures as the statement tables show them, restatements included.",
  original:
    "Figures as each period's own filings first printed them; a period first printed only as a later filing's comparative is left out.",
};

/** The market ratios the header shows, in this order, where the company has them. */
const HEADLINE = [
  "market_cap",
  "pe",
  "ev_ebitda",
  "ps",
  "p_fcf",
  "dividend_yield",
];

/** Keep the view in the URL, so it can be linked to. */
function writeUrl(view: RatiosView) {
  const query = writeView(window.location.search, view);
  window.history.replaceState(
    window.history.state,
    "",
    query ? `${window.location.pathname}?${query}` : window.location.pathname
  );
}

type ByGranularity = Partial<Record<RatioGranularity, RatioSeries[]>>;

/** Every period ratio on each span, so switching the timeline needs no reload. */
async function loadPeriods(ticker: string): Promise<ByGranularity> {
  const granularities: RatioGranularity[] = ["quarterly", "ttm", "yearly"];
  const lists = await Promise.all(
    granularities.map(granularity =>
      RatiosService.getPeriods({ ticker, granularity })
    )
  );
  return Object.fromEntries(
    granularities.map((granularity, i) => [granularity, lists[i]])
  );
}

function Spinner() {
  return (
    <div className="flex items-center justify-center py-8">
      <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-slate-900 dark:border-slate-100"></div>
      <span className={cn("ml-2", SECONDARY)}>Loading...</span>
    </div>
  );
}

function ErrorCard({ message }: { message: string }) {
  return (
    <Card className="mb-6 border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950">
      <CardContent className="pt-6">
        <p className="text-red-600 dark:text-red-400">{message}</p>
      </CardContent>
    </Card>
  );
}

export function RatiosPage({ ticker }: { ticker: string }) {
  const theme = useChartTheme();
  const searchParams = useSearchParams();
  const [view, setView] = useState<RatiosView>(() =>
    readView(searchParams.toString())
  );
  const [catalog, setCatalog] = useState<RatioDefinition[] | null>(null);
  const [periods, setPeriods] = useState<ByGranularity | null>(null);
  const [latest, setLatest] = useState<LatestRatios | null>(null);
  const [daily, setDaily] = useState<DailyRatios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [dailyLoading, setDailyLoading] = useState(true);

  const update = (next: RatiosView) => {
    setView(next);
    writeUrl(next);
  };

  useEffect(() => {
    let cancelled = false;
    RatiosService.getCatalog()
      .then(data => {
        if (!cancelled) setCatalog(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load ratios");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Another company's figures are never shown while this one's load.
    setPeriods(null);
    setError(null);
    loadPeriods(ticker)
      .then(data => {
        if (!cancelled) setPeriods(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load ratios");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ticker]);

  useEffect(() => {
    let cancelled = false;
    // A company with no priced listing has no market ratios: no header.
    RatiosService.getLatest([ticker], view.dailyBasis)
      .then(data => {
        if (!cancelled) setLatest(data[0] ?? null);
      })
      .catch(() => {
        if (!cancelled) setLatest(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, view.dailyBasis]);

  const { daily: dailyRatio, dailyRange, dailyBasis } = view;
  // The ratio's trailing or forward twin, drawn beside it where asked for
  // and the catalog has it.
  const twinKey = COUNTERPARTS[dailyRatio] ?? null;
  const twinDefinition = useMemo(
    () => (catalog ?? []).find(d => d.key === twinKey) ?? null,
    [catalog, twinKey]
  );
  const drawnTwin = view.compare && twinDefinition ? twinDefinition.key : null;
  useEffect(() => {
    let cancelled = false;
    setDailyLoading(true);
    setDailyError(null);
    RatiosService.getDaily({
      ticker,
      ratios: drawnTwin ? [dailyRatio, drawnTwin] : [dailyRatio],
      range: dailyRange,
      basis: dailyBasis,
      stats: true,
    })
      .then(data => {
        if (!cancelled) setDaily(data);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setDaily(null);
        setDailyError(
          e instanceof Error ? e.message : "Failed to load daily ratios"
        );
      })
      .finally(() => {
        if (!cancelled) setDailyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, dailyRatio, drawnTwin, dailyRange, dailyBasis]);

  const definitions = useMemo(
    () => new Map((catalog ?? []).map(d => [d.key, d])),
    [catalog]
  );
  const marketRatios = useMemo(
    () =>
      (catalog ?? [])
        .filter(d => d.family === "market")
        .sort((a, b) => a.display_order - b.display_order),
    [catalog]
  );
  const latestYear = periods ? latestYearOf(periods) : null;
  const fromFiscalYear = fromYear(latestYear, view.years);
  const sections = useMemo(
    () =>
      catalog && periods
        ? sectionsOf(
            catalog,
            periods,
            view.timeline,
            view.basis,
            fromFiscalYear
          )
        : null,
    [catalog, periods, view.timeline, view.basis, fromFiscalYear]
  );
  const dailyDefinition = definitions.get(view.daily) ?? null;
  // Drawn only once the response holds it, so a reload never draws a stale line.
  const compare = useMemo(
    () =>
      drawnTwin && twinDefinition && daily?.ratios.includes(drawnTwin)
        ? { ratio: drawnTwin, label: twinDefinition.label }
        : null,
    [drawnTwin, twinDefinition, daily]
  );
  const stats = daily?.stats?.[view.daily] ?? null;
  const bounds = axisBounds(stats);
  // The figure whose days at or below zero the chart tints, where it has any.
  const notMeaningful =
    daily?.gaps?.[view.daily]?.find(g => g.reason === "not_positive")
      ?.figures ?? null;
  const headline = latest
    ? HEADLINE.filter(key => typeof latest.market[key] === "number")
    : [];
  // The tiles that read a figure of the base from a stand-in, each with
  // that figure: Walmart's P/tangible book, not its P/E.
  const approximateHeadline = latest
    ? headline.flatMap(key => {
        const figures = approximateFigures(latest, key);
        const label = definitions.get(key)?.label ?? key;
        return figures.length > 0 ? [`${label} (${figures.join(", ")})`] : [];
      })
    : [];

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="mb-2 text-3xl font-bold text-slate-900 dark:text-slate-100">
              {ticker} Ratios
            </h1>
            <p className={SECONDARY}>
              Ratios computed from the statements, the KPIs, the share price and
              the analysts&apos; consensus, each traced to the figures and
              documents it reads.
            </p>
          </div>
          <CompanyNav ticker={ticker} current="ratios" />
        </div>

        {error && <ErrorCard message={error} />}

        {latest && headline.length > 0 && (
          <div className="mb-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {headline.map(key => {
                const definition = definitions.get(key);
                const value = latest.market[key];
                if (!definition || typeof value !== "number") return null;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => update({ ...view, daily: key })}
                    aria-pressed={view.daily === key}
                    className={cn(
                      "rounded-md border px-3 py-2 text-left",
                      view.daily === key
                        ? "border-slate-900 dark:border-slate-100"
                        : "border-slate-200 dark:border-slate-700"
                    )}
                  >
                    <div className={cn("text-xs", SECONDARY)}>
                      {definition.label}
                    </div>
                    <div className="text-lg font-semibold tabular-nums">
                      {formatRatio(value, definition.unit, latest.currency)}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className={cn("mt-2 text-xs", SECONDARY)}>
              Close of {dayLabel(latest.date)}
              {latest.fiscal_year !== null &&
                ` · on ${fiscalLabel(latest.fiscal_year, latest.fiscal_quarter || null)} figures`}
              {approximateHeadline.length > 0 &&
                ` · approximate: ${approximateHeadline.join("; ")}`}
              {latest.currency && ` · ${latest.currency}`}
            </p>
          </div>
        )}

        {marketRatios.length > 0 && (
          <Card className={cn("mb-8", dailyLoading && "opacity-60")}>
            <CardContent className="space-y-3 pt-6">
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  value={view.daily}
                  onValueChange={value => update({ ...view, daily: value })}
                >
                  <SelectTrigger aria-label="Market ratio" className="min-w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {marketRatios.map(d => (
                      <SelectItem key={d.key} value={d.key}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Segmented
                  label="Range"
                  options={PRICE_RANGES.map(value => ({
                    value,
                    label: RANGE_LABELS[value],
                  }))}
                  value={view.dailyRange}
                  onChange={value => update({ ...view, dailyRange: value })}
                />
                <Segmented
                  label="Daily basis"
                  options={(["as_known", "restated"] as DailyBasis[]).map(
                    value => ({ value, label: DAILY_BASIS_NAMES[value] })
                  )}
                  value={view.dailyBasis}
                  onChange={value => update({ ...view, dailyBasis: value })}
                />
                {twinDefinition && (
                  <label
                    className={cn("flex items-center gap-2 text-sm", SECONDARY)}
                  >
                    <input
                      type="checkbox"
                      checked={view.compare}
                      onChange={e =>
                        update({ ...view, compare: e.target.checked })
                      }
                    />
                    Beside {twinDefinition.label}
                  </label>
                )}
              </div>
              {dailyError && (
                <p className="text-sm text-red-600 dark:text-red-400">
                  {dailyError}
                </p>
              )}
              {daily && dailyDefinition && (
                <>
                  {stats && (
                    <p className="text-sm">
                      {stats.median !== null && (
                        <>
                          <span className={SECONDARY}>Median </span>
                          <span className="font-medium tabular-nums">
                            {formatRatio(
                              stats.median,
                              dailyDefinition.unit,
                              daily.currency
                            )}
                          </span>
                        </>
                      )}
                      {stats.mean !== null && (
                        <>
                          <span className={SECONDARY}> · mean </span>
                          <span className="font-medium tabular-nums">
                            {formatRatio(
                              stats.mean,
                              dailyDefinition.unit,
                              daily.currency
                            )}
                          </span>
                        </>
                      )}
                      {stats.min !== null && stats.max !== null && (
                        <>
                          <span className={SECONDARY}> · range </span>
                          <span className="font-medium tabular-nums">
                            {formatRatio(
                              stats.min,
                              dailyDefinition.unit,
                              daily.currency
                            )}
                            {" – "}
                            {formatRatio(
                              stats.max,
                              dailyDefinition.unit,
                              daily.currency
                            )}
                          </span>
                        </>
                      )}
                      {percentileText(stats.percentile) && (
                        <span className={SECONDARY}>
                          {" · the latest is "}
                          {percentileText(stats.percentile)}
                        </span>
                      )}
                    </p>
                  )}
                  {daily.rows.some(
                    r =>
                      r.values[view.daily] !== null ||
                      (compare !== null && r.values[compare.ratio] !== null)
                  ) ? (
                    <>
                      <ValuationChart
                        daily={daily}
                        ratio={view.daily}
                        unit={dailyDefinition.unit}
                        label={dailyDefinition.label}
                        compare={compare}
                        theme={theme}
                      />
                      {compare && (
                        <div
                          className={cn(
                            "flex flex-wrap items-center gap-x-4 text-xs",
                            SECONDARY
                          )}
                        >
                          {[
                            {
                              label: dailyDefinition.label,
                              color: theme.series[0],
                            },
                            { label: compare.label, color: theme.series[1] },
                          ].map(item => (
                            <span
                              key={item.label}
                              className="flex items-center gap-1.5"
                            >
                              <span
                                className="inline-block h-0.5 w-4"
                                style={{ background: item.color }}
                              />
                              {item.label}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className={cn("py-12 text-center text-sm", SECONDARY)}>
                      No values in this range.
                    </p>
                  )}
                  <p className={cn("text-xs", SECONDARY)}>
                    <span className="font-mono">{dailyDefinition.formula}</span>{" "}
                    · {dayLabel(daily.start)} to {dayLabel(daily.end)}
                    {stats?.p25 !== undefined &&
                      stats?.p25 !== null &&
                      " · the shaded band is the middle half of the window's days"}
                    {dailyDefinition &&
                      bounds.max !== null &&
                      ` · the axis stops at ${formatRatio(bounds.max, dailyDefinition.unit, daily.currency)}, and higher days run along its top, dashed, their highest marked`}
                    {dailyDefinition &&
                      bounds.min !== null &&
                      ` · the axis stops at ${formatRatio(bounds.min, dailyDefinition.unit, daily.currency)}, and lower days run along its bottom, dashed, their lowest marked`}
                    {notMeaningful &&
                      ` · tinted: days without a ${dailyDefinition.label}, its ${notMeaningful} at or below zero`}
                    {compare &&
                      ` · the band and median are ${dailyDefinition.label}'s`}
                    {compare &&
                      (compare.ratio.startsWith("forward_")
                        ? ` · ${compare.label} divides by the analysts' consensus for the next twelve months, as known each day`
                        : ` · ${dailyDefinition.label} divides by the analysts' consensus for the next twelve months, as known each day`)}
                    {" · dotted lines: a new period's figures take effect · "}
                    {DAILY_BASIS_NOTES[daily.basis]}
                  </p>
                </>
              )}
              {!daily && dailyLoading && !dailyError && <Spinner />}
            </CardContent>
          </Card>
        )}

        <div className="mb-6 flex flex-wrap items-center gap-3">
          <Segmented
            label="Timeline"
            options={(["quarterly", "ttm", "yearly"] as Timeline[]).map(
              value => ({ value, label: TIMELINE_NAMES[value] })
            )}
            value={view.timeline}
            onChange={value => update({ ...view, timeline: value })}
          />
          <Segmented
            label="History"
            options={YEAR_RANGES.map(r => ({
              value: r.years === null ? "all" : String(r.years),
              label: r.label,
            }))}
            value={view.years === null ? "all" : String(view.years)}
            onChange={value =>
              update({
                ...view,
                years: value === "all" ? null : Number(value),
              })
            }
          />
          <Segmented
            label="Basis"
            options={(["restated", "original"] as RatioBasis[]).map(value => ({
              value,
              label: BASIS_NAMES[value],
            }))}
            value={view.basis}
            onChange={value => update({ ...view, basis: value })}
          />
          <span className={cn("text-xs", SECONDARY)}>
            {BASIS_NOTES[view.basis]}
          </span>
        </div>

        {!sections && !error && (
          <Card>
            <CardContent className="pt-6">
              <Spinner />
            </CardContent>
          </Card>
        )}

        {sections && (
          <div className="space-y-10">
            {sections.map(section => (
              <section key={section.key}>
                <h2 className="mb-4 text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {section.title}
                </h2>
                {section.cards.length > 0 && (
                  <div className="grid gap-6 lg:grid-cols-2">
                    {section.cards.map(spec => (
                      <RatioCard
                        key={`${spec.definition.key}:${spec.granularity}`}
                        ticker={ticker}
                        spec={spec}
                        basis={view.basis}
                        fromFiscalYear={fromFiscalYear}
                        theme={theme}
                      />
                    ))}
                  </div>
                )}
                {section.yearlyOnly.length > 0 && (
                  <p className={cn("mt-3 text-sm", SECONDARY)}>
                    By fiscal year only, on the Years timeline:{" "}
                    {section.yearlyOnly.map(d => d.label).join(", ")}.
                  </p>
                )}
                {section.missing.length > 0 && (
                  <p className={cn("mt-3 text-sm", SECONDARY)}>
                    No value for {ticker}
                    {view.years !== null &&
                      ` in the last ${view.years} years`}:{" "}
                    {section.missing.map(d => d.label).join(", ")}.
                  </p>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
