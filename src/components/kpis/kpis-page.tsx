"use client";

import { calendarOf } from "@/lib/fiscal-period";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { CompanyNav } from "@/components/company-nav";
import { cn } from "@/lib/utils";
import {
  Granularity,
  GuidanceIssue,
  KpiSection,
  KpiSeries,
  KpisService,
} from "@/lib/services/kpis";
import { SplitsService, StockSplit } from "@/lib/services/splits";
import { PricesService } from "@/lib/services/prices";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  PeriodPriceLine,
  priceLineInUrl,
  pricesByOrder,
  withPriceLine,
} from "@/components/prices/price-model";
import { KpiCard } from "./kpi-card";
import {
  byRecency,
  groupTimelines,
  isStale,
  KpiGroup,
  latestFiscalYear,
  latestReported,
  latestResultOrder,
  LAYERS,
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
 * The page's sections, in order. The API puts each KPI in one (`group`) and
 * gives the GAAP results their order (`display_order`); other cards come
 * most recently reported first.
 */
const SECTIONS: Array<{ key: KpiSection; title: string }> = [
  { key: "gaap_results", title: "GAAP results" },
  { key: "operating", title: "Operating KPIs" },
  { key: "engagement", title: "Engagement" },
  { key: "retention", title: "Retention and churn" },
  { key: "non_gaap", title: "Non-GAAP measures" },
];

/**
 * The quarterly view also draws the figures a company publishes twice a year:
 * they have no quarters, and leaving them out would hide them altogether. A
 * series can change cadence (Netflix's hours viewed: quarters in its
 * 2011-2015 letters, halves from its 2023 engagement report); the API holds
 * no half beside a quarterly year, so a cut's halves join its quarters as
 * they are.
 */
async function loadQuarterly(ticker: string): Promise<KpiSeries[]> {
  const [quarterly, halfYearly] = await Promise.all([
    KpisService.getKpis(ticker, "quarterly"),
    KpisService.getKpis(ticker, "half_yearly").catch(() => []),
  ]);
  const key = (s: KpiSeries) => `${s.kpi}|${s.axis}|${s.member}`;
  const halvesOf = new Map(halfYearly.map(s => [key(s), s]));
  const merged = quarterly.map(s => {
    const halves = halvesOf.get(key(s));
    if (!halves) return s;
    halvesOf.delete(key(s));
    return { ...s, values: [...s.values, ...halves.values] };
  });
  return [...merged, ...halvesOf.values()];
}

/**
 * Both timelines at once: a card on one says what the other holds for its
 * KPI (full-year guidance beside quarterly results), and the page counts
 * the KPIs only the other one draws. Switching needs no reload.
 */
type ByTimeline<T> = Record<Granularity, T>;

async function loadKpis(ticker: string): Promise<ByTimeline<KpiSeries[]>> {
  const [quarterly, yearly] = await Promise.all([
    loadQuarterly(ticker),
    KpisService.getKpis(ticker, "yearly"),
  ]);
  return { quarterly, yearly };
}

const OTHER: ByTimeline<Granularity> = {
  quarterly: "yearly",
  yearly: "quarterly",
};

/** A card: the KPI on the page's timeline, and on the other one. */
interface CardSpec {
  group: KpiGroup;
  /** The same KPI on the other timeline, which the card points to. */
  other: KpiGroup | null;
  /** Its first fiscal year: the range's, or earlier for proposals before it. */
  fromFiscalYear: number | null;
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

/** `?price=1` draws the share price beside every KPI. */
function writeShowPrice(show: boolean) {
  const query = withPriceLine(window.location.search, show);
  window.history.replaceState(
    window.history.state,
    "",
    query ? `${window.location.pathname}?${query}` : window.location.pathname
  );
}

/** Whether a KPI has proposed facts waiting for review. */
function hasProposals(group: KpiGroup | undefined): boolean {
  return Boolean(
    group?.views.some(view =>
      view.series.some(
        s =>
          s.layers.proposed_result.size > 0 ||
          s.layers.proposed_guidance.size > 0
      )
    )
  );
}

/** The earliest fiscal year a KPI has a proposal for, on its timeline. */
function firstProposalYear(group: KpiGroup): number | null {
  let first: number | null = null;
  for (const view of group.views) {
    for (const layer of ["proposed_result", "proposed_guidance"] as const) {
      const years = periodsOf(view, group.granularity, null, [layer]).map(
        p => p.fiscalYear
      );
      for (const year of years)
        if (first === null || year < first) first = year;
    }
  }
  return first;
}

/** Whether a group draws anything from this fiscal year on. */
function inRange(group: KpiGroup | undefined, from: number | null): boolean {
  return Boolean(
    group?.views.some(
      view => periodsOf(view, group.granularity, from, LAYERS).length > 0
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
  const [series, setSeries] = useState<ByTimeline<KpiSeries[]> | null>(null);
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
    loadKpis(ticker)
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
  }, [ticker, version]);

  const [splits, setSplits] = useState<StockSplit[]>([]);
  useEffect(() => {
    let cancelled = false;
    // Another company's splits are never drawn while this one's load.
    setSplits([]);
    SplitsService.getSplits(ticker)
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

  // The share price per fiscal period, on both timelines, once it is asked
  // for; null while it loads or where the company has no prices.
  const [showPrice, setShowPrice] = useState(() =>
    priceLineInUrl(searchParams.toString())
  );
  const [prices, setPrices] = useState<ByTimeline<PeriodPriceLine> | null>(
    null
  );
  const [pricesMissing, setPricesMissing] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setPrices(null);
    setPricesMissing(false);
    if (!showPrice) return;
    Promise.all([
      PricesService.getPeriods(ticker, "quarterly"),
      PricesService.getPeriods(ticker, "yearly"),
    ])
      .then(([quarterly, yearly]) => {
        if (cancelled) return;
        setPrices({
          quarterly: {
            values: pricesByOrder(quarterly.periods),
            currency: quarterly.currency,
          },
          yearly: {
            values: pricesByOrder(yearly.periods),
            currency: yearly.currency,
          },
        });
      })
      .catch(() => {
        if (!cancelled) setPricesMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [ticker, showPrice]);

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

  const reviewing = review !== null;
  const proposals = review?.proposals;
  const accepted = review?.accepted;
  const timelines = useMemo<ByTimeline<KpiGroup[]> | null>(() => {
    if (!series) return null;
    const extras = { guidance, proposals, accepted };
    // One call for both, so a member keeps its color on either timeline.
    return groupTimelines(series, extras);
  }, [series, guidance, proposals, accepted]);
  const allSeries = useMemo(
    () => (series ? [...series.quarterly, ...series.yearly] : []),
    [series]
  );
  // Where a period's end month comes from when no result gives it: guidance
  // for a quarter that has not ended yet.
  const calendar = useMemo(
    () => (series ? calendarOf(allSeries.flatMap(s => s.values)) : null),
    [series, allSeries]
  );
  const years = RANGES.find(r => r.label === range)?.years ?? null;
  const latestYear = series ? latestFiscalYear(allSeries) : null;
  const fromFiscalYear =
    years !== null && latestYear !== null ? latestYear - years + 1 : null;
  // The company's latest result on each timeline: a card that stops before
  // it shows the gap up to it.
  const latestByTimeline = useMemo<ByTimeline<number | null>>(
    () => ({
      quarterly: timelines ? latestResultOrder(timelines.quarterly) : null,
      yearly: timelines ? latestResultOrder(timelines.yearly) : null,
    }),
    [timelines]
  );

  // One card a KPI with figures on the page's timeline in the range. In
  // review, a KPI whose proposals all precede the range is drawn from its
  // first proposal, so every proposal is on a chart. A KPI the company
  // stopped reporting has nothing in a recent range, and one reported only
  // for full years nothing by quarter (or the reverse): each is counted,
  // with the switch that draws it, not drawn as an empty card.
  const { cards, hidden, elsewhere, offPage } = useMemo(() => {
    const out: CardSpec[] = [];
    // KPIs with no card here that a switch draws: all history, or the
    // other timeline.
    const offPage = new Set<string>();
    if (!timelines) return { cards: out, hidden: 0, elsewhere: 0, offPage };
    const here = new Map(timelines[granularity].map(g => [g.kpi, g]));
    const there = new Map(timelines[OTHER[granularity]].map(g => [g.kpi, g]));
    let hidden = 0;
    let elsewhere = 0;
    for (const kpi of new Set([...here.keys(), ...there.keys()])) {
      const main = here.get(kpi);
      const other = there.get(kpi) ?? null;
      if (inRange(main, fromFiscalYear)) {
        out.push({ group: main!, other, fromFiscalYear });
      } else if (reviewing && hasProposals(main)) {
        out.push({
          group: main!,
          other,
          fromFiscalYear: firstProposalYear(main!),
        });
      } else {
        offPage.add(kpi);
        if (inRange(other ?? undefined, fromFiscalYear)) {
          elsewhere += 1;
        } else {
          hidden += 1;
        }
      }
    }
    return { cards: out, hidden, elsewhere, offPage };
  }, [timelines, granularity, fromFiscalYear, reviewing]);

  // Within a section, the most recently reported KPI first, then the one
  // with the longest record. One the company has not reported for three
  // years is folded under the section until opened.
  const recency = useMemo(
    () => new Map(cards.map(c => [c.group.kpi, recencyOf(c.group)])),
    [cards]
  );
  const recencyOfGroup = (group: KpiGroup) =>
    recency.get(group.kpi) ?? recencyOf(group);
  // Cards with a place first, in it; the rest by how recently they report.
  const byPlace = (a: KpiGroup, b: KpiGroup) =>
    a.displayOrder !== null || b.displayOrder !== null
      ? (a.displayOrder ?? Number.MAX_SAFE_INTEGER) -
        (b.displayOrder ?? Number.MAX_SAFE_INTEGER)
      : byRecency(recencyOfGroup(a), recencyOfGroup(b));
  const latestOrder = latestReported(recency.values());
  // In review, a card with proposals stays open: folded, they would show
  // nowhere, since the uncharted list skips every KPI that has a card. The
  // other timeline's proposals are drawn on its own view.
  const folds = (card: CardSpec) =>
    isStale(recencyOfGroup(card.group), latestOrder) &&
    !(review && hasProposals(card.group));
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
          <CompanyNav ticker={ticker} current="kpis" />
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
          <div className="flex items-center gap-2">
            <Switch
              id="kpis-share-price"
              checked={showPrice}
              onCheckedChange={show => {
                setShowPrice(show);
                writeShowPrice(show);
              }}
            />
            <Label htmlFor="kpis-share-price" className="cursor-pointer">
              Share price
            </Label>
            {showPrice && pricesMissing && (
              <span className="text-sm text-slate-500 dark:text-slate-400">
                No prices are stored for {ticker}
              </span>
            )}
          </div>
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

        {series !== null &&
          cards.length === 0 &&
          hidden === 0 &&
          elsewhere === 0 &&
          !error && (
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
            const inSection = cards
              .filter(c => c.group.group === section.key)
              .sort((a, b) => byPlace(a.group, b.group));
            if (!inSection.length) return null;
            const current = inSection.filter(c => !folds(c));
            const older = inSection.filter(folds);
            const open = opened.has(section.key);
            const grid = (specs: CardSpec[]) => (
              <div className="grid gap-6 lg:grid-cols-2">
                {specs.map(({ group, other, fromFiscalYear: from }) => (
                  <KpiCard
                    key={`${group.kpi}-${granularity}`}
                    group={group}
                    other={other}
                    fromFiscalYear={from}
                    latestByTimeline={latestByTimeline}
                    calendar={calendar}
                    splits={splits}
                    price={prices?.[group.granularity] ?? null}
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

          {elsewhere > 0 && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {elsewhere === 1 ? "1 KPI has" : `${elsewhere} KPIs have`}{" "}
              {granularity === "quarterly"
                ? "figures in this range only for full years."
                : "figures in this range only by quarter."}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => {
                  setGranularity(OTHER[granularity]);
                  writeGranularity(OTHER[granularity]);
                }}
              >
                Show {OTHER[granularity]}
              </button>
            </p>
          )}

          {review && (
            <UnchartedProposals
              review={review}
              charted={
                new Set(
                  cards
                    .filter(c => SECTIONS.some(s => s.key === c.group.group))
                    .map(c => c.group.kpi)
                )
              }
              offPage={offPage}
            />
          )}
        </div>
      </div>
    </div>
  );
}
