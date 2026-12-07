"use client";

import { calendarOf } from "@/lib/fiscal-period";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  Granularity,
  GuidanceIssue,
  KpiSeries,
  KpisService,
  StockSplit,
} from "@/lib/services/kpis";
import { GuidanceTable } from "./guidance-table";
import { KpiCard } from "./kpi-card";
import {
  byRecency,
  groupKpis,
  isStale,
  KpiGroup,
  latestFiscalYear,
  latestReported,
  periodsOf,
  recencyOf,
  STALE_YEARS,
} from "./kpi-model";
import { ReviewBar, UnchartedProposals } from "./review/review-sections";
import { useKpiReview } from "./review/use-kpi-review";

interface KpisPageProps {
  ticker: string;
}

/** Years of history shown; null is all of it. */
const RANGES: Array<{ label: string; years: number | null }> = [
  { label: "5 years", years: 5 },
  { label: "10 years", years: 10 },
  { label: "All", years: null },
];

/**
 * The headline GAAP results, in the order an earnings release gives them.
 * The refresh takes each from the 10-Q or 10-K where one filed it, else from
 * the release's tables or prose.
 */
const GAAP_RESULTS = [
  "revenue",
  "gross_margin",
  "operating_income",
  "operating_margin",
  "net_income",
  "eps_diluted",
  "operating_cash_flow",
];
const isGaapResult = (group: KpiGroup) =>
  GAAP_RESULTS.includes(group.kpi) || group.category === "anchor";

const SECTIONS: Array<{
  key: string;
  title: string;
  holds: (group: KpiGroup) => boolean;
  /** Fixed card order; otherwise the most recently reported first. */
  order?: (a: KpiGroup, b: KpiGroup) => number;
}> = [
  {
    key: "gaap",
    title: "GAAP results",
    holds: isGaapResult,
    order: (a, b) => rank(a.kpi) - rank(b.kpi),
  },
  ...(
    [
      ["operating", "Operating KPIs"],
      ["engagement", "Engagement"],
      ["retention", "Retention and churn"],
      ["non_gaap", "Non-GAAP measures"],
    ] as const
  ).map(([category, title]) => ({
    key: category,
    title,
    holds: (group: KpiGroup) =>
      group.category === category && !isGaapResult(group),
  })),
];

function rank(kpi: string): number {
  const at = GAAP_RESULTS.indexOf(kpi);
  return at < 0 ? GAAP_RESULTS.length : at;
}

/**
 * The quarterly view also draws the figures a company publishes twice a year:
 * they have no quarters, and leaving them out would hide them altogether.
 */
async function loadKpis(
  ticker: string,
  granularity: Granularity
): Promise<KpiSeries[]> {
  if (granularity !== "quarterly") {
    return KpisService.getKpis(ticker, granularity, true);
  }
  const [quarterly, halfYearly] = await Promise.all([
    KpisService.getKpis(ticker, "quarterly", true),
    KpisService.getKpis(ticker, "half_yearly", true).catch(() => []),
  ]);
  // A series can change cadence (Netflix's hours viewed: quarters in its
  // 2011-2015 letters, halves from its 2023 engagement report), so a cut's
  // halves join its quarters, but only in years with no quarter nor one
  // beside them: a half beside quarters would take its second quarter's slot.
  const key = (s: KpiSeries) => `${s.kpi}|${s.axis}|${s.member}`;
  const halvesOf = new Map(halfYearly.map(s => [key(s), s]));
  const merged = quarterly.map(s => {
    const halves = halvesOf.get(key(s));
    if (!halves) return s;
    halvesOf.delete(key(s));
    const years = new Set(s.values.map(v => v.fiscal_year));
    const apart = halves.values.filter(
      v => ![-1, 0, 1].some(d => years.has(v.fiscal_year + d))
    );
    return { ...s, values: [...s.values, ...apart] };
  });
  return [...merged, ...halvesOf.values()];
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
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

/** Keep the granularity in the URL, so a view can be linked to. */
function writeGranularity(granularity: Granularity) {
  const params = new URLSearchParams(window.location.search);
  if (granularity === "quarterly") {
    params.delete("granularity");
  } else {
    params.set("granularity", granularity);
  }
  const query = params.toString();
  window.history.replaceState(
    window.history.state,
    "",
    query ? `${window.location.pathname}?${query}` : window.location.pathname
  );
}

/** Whether a KPI has proposed facts waiting for review. */
function hasProposals(group: KpiGroup): boolean {
  return group.views.some(view =>
    view.series.some(
      s =>
        s.layers.proposed_result.size > 0 || s.layers.proposed_guidance.size > 0
    )
  );
}

export function KpisPage({ ticker }: KpisPageProps) {
  // `?granularity=yearly` and `?cut=Geographical` open the page on that view.
  const searchParams = useSearchParams();
  const initialCut = searchParams.get("cut");
  const [granularity, setGranularity] = useState<Granularity>(
    searchParams.get("granularity") === "yearly" ? "yearly" : "quarterly"
  );
  // `?range=5`, `?range=10` or `?range=all`; ten years unless asked.
  const [range, setRange] = useState(
    () =>
      RANGES.find(r => String(r.years ?? "all") === searchParams.get("range"))
        ?.label ?? "10 years"
  );
  const [series, setSeries] = useState<KpiSeries[] | null>(null);
  const [guidance, setGuidance] = useState<GuidanceIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // `?review=1` shows proposed facts and data issues beside each KPI.
  const review = useKpiReview(ticker, searchParams.get("review") === "1");
  // Bumped once decisions are applied, to load the rebuilt tables.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadKpis(ticker, granularity)
      .then(data => {
        if (!cancelled) setSeries(data);
      })
      .catch(() => {
        if (!cancelled) setError(`Failed to load KPIs for ${ticker}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, granularity, version]);

  const [splits, setSplits] = useState<StockSplit[]>([]);
  useEffect(() => {
    let cancelled = false;
    // Another company's splits are never drawn while this one's load.
    setSplits([]);
    KpisService.getSplits(ticker)
      .then(data => {
        if (!cancelled) setSplits(data);
      })
      .catch(() => {
        if (!cancelled) setSplits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker]);

  useEffect(() => {
    let cancelled = false;
    KpisService.getGuidance(ticker)
      .then(data => {
        if (!cancelled) setGuidance(data);
      })
      .catch(() => {
        if (!cancelled) setGuidance([]);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, version]);

  const proposals = review?.proposals;
  const accepted = review?.accepted;
  const groups = useMemo(
    () =>
      series
        ? groupKpis(series, granularity, { guidance, proposals, accepted })
        : [],
    [series, granularity, guidance, proposals, accepted]
  );
  // Where a period's end month comes from when no result gives it: guidance
  // for a quarter that has not ended yet.
  const calendar = useMemo(
    () => (series ? calendarOf(series.flatMap(s => s.values)) : null),
    [series]
  );
  const years = RANGES.find(r => r.label === range)?.years ?? null;
  const latestYear = series ? latestFiscalYear(series) : null;
  const fromFiscalYear =
    years !== null && latestYear !== null ? latestYear - years + 1 : null;

  // A KPI the company stopped reporting has nothing in a recent range; it is
  // counted, not drawn as an empty card.
  const inRange = (group: KpiGroup) =>
    group.views.some(
      view => periodsOf(view, granularity, fromFiscalYear).length > 0
    );
  const shown = groups.filter(inRange);
  const hidden = groups.length - shown.length;

  // Within a section, the most recently reported KPI first, then the one
  // with the longest record. One the company has not reported for three
  // years is folded under the section until opened.
  const recency = useMemo(
    () => new Map(groups.map(g => [g.kpi, recencyOf(g, granularity)])),
    [groups, granularity]
  );
  const recencyOfGroup = (group: KpiGroup) =>
    recency.get(group.kpi) ?? recencyOf(group, granularity);
  const latestOrder = latestReported(recency.values());
  // In review, a card with proposals stays open: folded, they would show
  // nowhere, since the uncharted list skips every KPI that has a card.
  const folds = (group: KpiGroup) =>
    isStale(recencyOfGroup(group), latestOrder, granularity) &&
    !(review && hasProposals(group));
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const toggle = (category: string) =>
    setOpened(previous => {
      const next = new Set(previous);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="mb-2 text-3xl font-bold text-slate-900 dark:text-slate-100">
              {ticker} KPIs
            </h1>
            <p className="text-slate-600 dark:text-slate-400">
              Operating KPIs, non-GAAP measures and guidance from earnings
              releases, shareholder letters and IR documents. Every value links
              to where it is printed.
            </p>
          </div>
          <nav className="flex gap-4 text-sm text-slate-600 dark:text-slate-400">
            <Link
              className="underline underline-offset-2"
              href={`/${ticker}/charts`}
            >
              Charts
            </Link>
            <Link
              className="underline underline-offset-2"
              href={`/${ticker}/statements`}
            >
              Statements
            </Link>
          </nav>
        </div>

        {review && (
          <ReviewBar
            ticker={ticker}
            review={review}
            onApplied={() => setVersion(v => v + 1)}
          />
        )}

        {/* One filter row; it scopes every chart below. */}
        <div className="mb-6 flex flex-wrap gap-3">
          <Segmented
            label="Granularity"
            value={granularity}
            onChange={value => {
              setGranularity(value);
              writeGranularity(value);
            }}
            options={[
              { value: "quarterly", label: "Quarterly" },
              { value: "yearly", label: "Yearly" },
            ]}
          />
          <Segmented
            label="History"
            value={range}
            onChange={setRange}
            options={RANGES.map(r => ({ value: r.label, label: r.label }))}
          />
        </div>

        {error && (
          <Card className="mb-6 border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950">
            <CardContent className="pt-6">
              <p className="text-red-600 dark:text-red-400">{error}</p>
            </CardContent>
          </Card>
        )}

        {series === null && loading && (
          <p className="text-slate-600 dark:text-slate-400">Loading…</p>
        )}

        {series !== null && groups.length === 0 && !error && (
          <Card>
            <CardContent className="pt-6">
              <p className="text-slate-600 dark:text-slate-400">
                No KPIs have been collected for {ticker} yet.
              </p>
            </CardContent>
          </Card>
        )}

        {/* A refetch holds the previous render, dimmed, with no layout jump. */}
        <div className={cn("space-y-10", loading && "opacity-60")}>
          {SECTIONS.map(section => {
            const inSection = shown
              .filter(section.holds)
              .sort(
                section.order ??
                  ((a, b) => byRecency(recencyOfGroup(a), recencyOfGroup(b)))
              );
            if (!inSection.length) return null;
            const current = inSection.filter(g => !folds(g));
            const older = inSection.filter(folds);
            const open = opened.has(section.key);
            const grid = (cards: KpiGroup[]) => (
              <div className="grid gap-6 lg:grid-cols-2">
                {cards.map(group => (
                  <KpiCard
                    key={`${group.kpi}-${granularity}`}
                    group={group}
                    granularity={granularity}
                    fromFiscalYear={fromFiscalYear}
                    calendar={calendar}
                    splits={splits}
                    initialCut={initialCut}
                    review={review}
                    onGranularityChange={value => {
                      setGranularity(value);
                      writeGranularity(value);
                    }}
                    onShowAllHistory={() => setRange("All")}
                  />
                ))}
              </div>
            );
            return (
              <section key={section.key}>
                <h2 className="mb-4 text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {section.title}
                </h2>
                {current.length > 0 && grid(current)}
                {/* The fold heads the older cards, opened or not. */}
                {older.length > 0 && (
                  <button
                    type="button"
                    className={cn(
                      "text-sm text-slate-600 underline underline-offset-2 dark:text-slate-400",
                      current.length > 0 && "mt-4",
                      open && "mb-4"
                    )}
                    aria-expanded={open}
                    onClick={() => toggle(section.key)}
                  >
                    {open ? "Hide" : "Show"}{" "}
                    {older.length === 1 ? "1 KPI" : `${older.length} KPIs`} not
                    reported in the last {STALE_YEARS} years
                  </button>
                )}
                {open && older.length > 0 && grid(older)}
              </section>
            );
          })}

          {hidden > 0 && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {hidden === 1
                ? "1 KPI has no values in this range"
                : `${hidden} KPIs have no values in this range`}
              ; the company stopped reporting {hidden === 1 ? "it" : "them"}{" "}
              earlier.{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => setRange("All")}
              >
                Show all history
              </button>
            </p>
          )}

          {review && (
            <UnchartedProposals
              review={review}
              charted={
                new Set(
                  shown
                    .filter(g => SECTIONS.some(s => s.holds(g)))
                    .map(g => g.kpi)
                )
              }
            />
          )}

          {guidance.length > 0 && (
            <section>
              <Card>
                <CardHeader>
                  <CardTitle>Guidance</CardTitle>
                  <CardDescription>
                    What the company said it expected, when it said it, and the
                    result. Hover a source link for the quoted sentence.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <GuidanceTable issues={guidance} />
                </CardContent>
              </Card>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
