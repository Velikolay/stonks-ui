/**
 * The estimates page's logic, kept free of React and ECharts so it can be
 * checked on its own: the consensus table's rows, the consensus as known on
 * each day of a period's history, the periods a reader can pick, the
 * surprises summary, figures' formatting and the view in the URL.
 */
import type {
  Consensus,
  Estimate,
  EstimateMetric,
  EstimateOrigin,
  Surprise,
} from "@/lib/services/estimates";

/** A snapshot stays the consensus for this many days after it was last seen. */
export const STALE_DAYS = 120;

export const ORIGIN_NAMES: Record<EstimateOrigin, string> = {
  provider: "Provider",
  trend: "Provider's trend",
  history: "Provider's record",
  archive: "Archived page",
  archive_trend: "Archived page's trend",
  other_site: "Another site's archived page",
  manual: "Public page",
};

/** What each origin means, where the page explains a figure's source. */
export const ORIGIN_NOTES: Record<EstimateOrigin, string> = {
  provider: "the provider's response on the day",
  trend: "the provider's record of its mean 7 to 90 days before",
  history: "the provider's record of each quarter",
  archive: "the Internet Archive's copy of the provider's page",
  archive_trend:
    "an archived copy's record of the provider's mean 7 to 90 days before it",
  other_site:
    "the Internet Archive's copy of another site's consensus, where no copy of the provider's is known",
  manual: "a public page an agent read, for a year the provider does not serve",
};

/** The sites whose archived pages are read, by their `source`. */
export const SITE_NAMES: Record<string, string> = {
  stockanalysis: "stockanalysis.com",
  marketwatch: "MarketWatch",
  barrons: "Barron's",
};

/** An origin's name, with its site where the origin is another site's page. */
export function originLabel(origin: EstimateOrigin, source: string): string {
  const site = origin === "other_site" ? SITE_NAMES[source] : undefined;
  return site ? `${ORIGIN_NAMES[origin]} (${site})` : ORIGIN_NAMES[origin];
}

/** "2027:1" for a quarter, "2027:0" for a year, "long_term" for the rate. */
export type PeriodKey = string;

export const LONG_TERM: PeriodKey = "long_term";

export function periodKey(
  fiscalYear: number | null,
  fiscalQuarter: number | null
): PeriodKey {
  return fiscalYear === null
    ? LONG_TERM
    : `${fiscalYear}:${fiscalQuarter ?? 0}`;
}

export function parsePeriodKey(
  key: PeriodKey
): { fiscalYear: number; fiscalQuarter: number } | null {
  const match = /^(\d{4}):([0-4])$/.exec(key);
  return match
    ? { fiscalYear: Number(match[1]), fiscalQuarter: Number(match[2]) }
    : null;
}

/** One row of the consensus table: a period's EPS and revenue. */
export interface ConsensusRow {
  key: PeriodKey;
  fiscalYear: number;
  /** 0 for a year. */
  fiscalQuarter: number;
  periodEnd: string | null;
  eps: Estimate | null;
  revenue: Estimate | null;
}

/** The table's rows, quarters then years, soonest first, and the long-term rate. */
export function consensusRows(consensus: Consensus): {
  rows: ConsensusRow[];
  longTerm: Estimate | null;
} {
  const byKey = new Map<PeriodKey, ConsensusRow>();
  let longTerm: Estimate | null = null;
  for (const estimate of consensus.estimates) {
    if (estimate.fiscal_year === null) {
      if (estimate.metric === "eps_growth_long_term") longTerm = estimate;
      continue;
    }
    const quarter = estimate.fiscal_quarter ?? 0;
    const key = periodKey(estimate.fiscal_year, quarter);
    const row = byKey.get(key) ?? {
      key,
      fiscalYear: estimate.fiscal_year,
      fiscalQuarter: quarter,
      periodEnd: estimate.period_end,
      eps: null,
      revenue: null,
    };
    if (estimate.metric === "eps") row.eps = estimate;
    if (estimate.metric === "revenue") row.revenue = estimate;
    row.periodEnd ??= estimate.period_end;
    byKey.set(key, row);
  }
  const rows = [...byKey.values()].sort((a, b) => {
    const kind = Number(a.fiscalQuarter === 0) - Number(b.fiscalQuarter === 0);
    if (kind !== 0) return kind;
    return a.fiscalYear - b.fiscalYear || a.fiscalQuarter - b.fiscalQuarter;
  });
  return { rows, longTerm };
}

/** The consensus over the provider's figure a year before, in percent. */
export function growthOverYearAgo(estimate: Estimate | null): number | null {
  if (!estimate || estimate.year_ago === null || estimate.year_ago <= 0) {
    return null;
  }
  return (estimate.mean / estimate.year_ago - 1) * 100;
}

const COMPACT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});

/**
 * A figure by its metric: EPS in full with its currency ($2.92, NT$29.43),
 * revenue compact ($156.58B), a long-term rate, stored as a fraction, in
 * percent (8.56%).
 */
export function formatEstimate(
  value: number,
  metric: EstimateMetric,
  symbol: string,
  /** Decimals of an EPS figure; an axis over a narrow range needs more. */
  digits = 2
): string {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (metric === "eps_growth_long_term") {
    return `${sign}${(abs * 100).toFixed(2)}%`;
  }
  if (metric === "revenue") return `${sign}${symbol}${COMPACT.format(abs)}`;
  return `${sign}${symbol}${abs.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

/** The decimals an EPS axis needs to tell its labels apart, over a span. */
export function axisDigits(span: number): number {
  if (!(span > 0)) return 2;
  // About four labels a span: each a step of a quarter of it.
  return Math.min(4, Math.max(2, Math.ceil(-Math.log10(span / 4))));
}

/** "+5.2%", "−3.1%". */
export function formatChange(percent: number, digits = 1): string {
  const sign = percent > 0 ? "+" : percent < 0 ? "−" : "";
  return `${sign}${Math.abs(percent).toFixed(digits)}%`;
}

function toDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function fromDay(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return fromDay(toDay(iso) + days);
}

/** The run of days one snapshot was the consensus as known, both ends in. */
export interface Step {
  start: string;
  end: string;
  snapshot: Estimate;
}

/**
 * The consensus as known on each day, as `/estimates/?as_of=` reads it: on a
 * day, the latest snapshot that began by then (of two that began the same
 * day, the later in the list), while it was seen within the stale days and
 * the period's results were not out. A day no snapshot reaches is a gap.
 * No step runs past `today`: the stale days reach no day not yet come.
 */
export function asKnownSteps(
  snapshots: Estimate[],
  reportedOn: string | null,
  today: string | null = null,
  staleDays = STALE_DAYS
): Step[] {
  const steps: Step[] = [];
  const reportedEnd = reportedOn ? addDays(reportedOn, -1) : null;
  const lastDay =
    reportedEnd && today
      ? reportedEnd < today
        ? reportedEnd
        : today
      : (reportedEnd ?? today);
  snapshots.forEach((snapshot, i) => {
    const next = snapshots.slice(i + 1).find(s => s.as_of >= snapshot.as_of);
    if (next && next.as_of === snapshot.as_of) return;
    const ends = [addDays(snapshot.seen_through, staleDays)];
    if (next) ends.push(addDays(next.as_of, -1));
    if (lastDay) ends.push(lastDay);
    const end = ends.reduce((a, b) => (a < b ? a : b));
    if (end >= snapshot.as_of) {
      steps.push({ start: snapshot.as_of, end, snapshot });
    }
  });
  return steps;
}

/**
 * A step line's points, held flat until the next point: each step's start,
 * and where the next step does not follow on the next day, its end and a
 * break.
 */
export function stepPoints(
  steps: Step[],
  value: (snapshot: Estimate) => number | null
): Array<[string, number | null]> {
  const points: Array<[string, number | null]> = [];
  steps.forEach((step, i) => {
    const y = value(step.snapshot);
    points.push([step.start, y]);
    const next = steps[i + 1];
    if (!next || next.start !== addDays(step.end, 1)) {
      points.push([step.end, y]);
      if (next) points.push([addDays(step.end, 1), null]);
    }
  });
  return points;
}

/** The step in force on a day, if any. */
export function stepOn(steps: Step[], day: string): Step | null {
  return steps.find(s => s.start <= day && day <= s.end) ?? null;
}

/** How much the consensus moved from the first day known to the last. */
export function revision(steps: Step[]): {
  first: Step;
  last: Step;
  percent: number | null;
} | null {
  if (steps.length === 0) return null;
  const first = steps[0];
  const last = steps[steps.length - 1];
  const from = first.snapshot.mean;
  return {
    first,
    last,
    percent: from > 0 ? (last.snapshot.mean / from - 1) * 100 : null,
  };
}

/** A period a reader can follow, ahead or reported. */
export interface PeriodOption {
  key: PeriodKey;
  fiscalYear: number | null;
  fiscalQuarter: number | null;
  periodEnd: string | null;
  reportedOn: string | null;
}

/**
 * The periods whose consensus history can be drawn: those ahead on the day,
 * then those reported, latest first, each year before its quarters; the
 * long-term rate last, for EPS. A reported year is one whose fourth quarter
 * the provider reports.
 */
export function periodOptions(
  consensus: Consensus | null,
  surprises: Surprise[],
  metric: "eps" | "revenue"
): { ahead: PeriodOption[]; reported: PeriodOption[]; longTerm: boolean } {
  const ahead: PeriodOption[] = [];
  const seen = new Set<PeriodKey>();
  if (consensus) {
    for (const row of consensusRows(consensus).rows) {
      if (!(metric === "eps" ? row.eps : row.revenue)) continue;
      ahead.push({
        key: row.key,
        fiscalYear: row.fiscalYear,
        fiscalQuarter: row.fiscalQuarter,
        periodEnd: row.periodEnd,
        reportedOn: null,
      });
      seen.add(row.key);
    }
  }
  const reported: PeriodOption[] = [];
  const quarters = surprises
    .filter(s => s.reported_on !== null)
    .sort(
      (a, b) =>
        b.fiscal_year - a.fiscal_year || b.fiscal_quarter - a.fiscal_quarter
    );
  for (const quarter of quarters) {
    if (quarter.fiscal_quarter === 4) {
      const yearKey = periodKey(quarter.fiscal_year, 0);
      if (!seen.has(yearKey)) {
        seen.add(yearKey);
        reported.push({
          key: yearKey,
          fiscalYear: quarter.fiscal_year,
          fiscalQuarter: 0,
          periodEnd: quarter.period_end,
          reportedOn: quarter.reported_on,
        });
      }
    }
    const key = periodKey(quarter.fiscal_year, quarter.fiscal_quarter);
    if (seen.has(key)) continue;
    seen.add(key);
    reported.push({
      key,
      fiscalYear: quarter.fiscal_year,
      fiscalQuarter: quarter.fiscal_quarter,
      periodEnd: quarter.period_end,
      reportedOn: quarter.reported_on,
    });
  }
  const longTerm =
    metric === "eps" &&
    Boolean(
      consensus?.estimates.some(e => e.metric === "eps_growth_long_term")
    );
  return { ahead, reported, longTerm };
}

/**
 * One axis holds one currency: the snapshots in the currency the latest one
 * names that names any, and those that name none (the provider's pages
 * before about 2010), read as it. The rest are left out, by currency:
 * TSMC's archived revenue is in US dollars and its live revenue in New
 * Taiwan dollars, ASML's archived EPS in dollars and its live EPS in euros.
 */
export function inOneCurrency(snapshots: Estimate[]): {
  snapshots: Estimate[];
  currency: string | null;
  leftOut: Array<{ currency: string; count: number }>;
  unnamed: number;
} {
  let latest: Estimate | null = null;
  for (const s of snapshots) {
    if (s.currency && (!latest || s.as_of >= latest.as_of)) latest = s;
  }
  const currency = latest?.currency ?? null;
  const kept: Estimate[] = [];
  const out = new Map<string, number>();
  let unnamed = 0;
  for (const s of snapshots) {
    if (!s.currency) {
      kept.push(s);
      unnamed += 1;
    } else if (s.currency === currency) {
      kept.push(s);
    } else {
      out.set(s.currency, (out.get(s.currency) ?? 0) + 1);
    }
  }
  return {
    snapshots: kept,
    currency,
    leftOut: [...out.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([c, count]) => ({ currency: c, count })),
    // Only worth saying beside snapshots that do name the currency.
    unnamed: currency ? unnamed : 0,
  };
}

/** A quarter's place on the surprises chart, its surprise if one is stored. */
export interface QuarterSlot {
  fiscalYear: number;
  fiscalQuarter: number;
  surprise: Surprise | null;
}

/**
 * Every fiscal quarter from the first to the last, in order: a quarter with
 * nothing stored keeps its place as an empty slot, so a missing quarter
 * shows as a gap instead of closing up (Apple's third and fourth quarters
 * of fiscal 2025, which Yahoo's record stops before and its live figures
 * start after).
 */
export function quarterSlots(quarters: Surprise[]): QuarterSlot[] {
  const index = (fy: number, fq: number) => fy * 4 + fq - 1;
  const byIndex = new Map<number, Surprise>();
  for (const q of quarters) {
    byIndex.set(index(q.fiscal_year, q.fiscal_quarter), q);
  }
  if (byIndex.size === 0) return [];
  const keys = [...byIndex.keys()];
  const first = Math.min(...keys);
  const last = Math.max(...keys);
  const slots: QuarterSlot[] = [];
  for (let i = first; i <= last; i++) {
    slots.push({
      fiscalYear: Math.floor(i / 4),
      fiscalQuarter: (i % 4) + 1,
      surprise: byIndex.get(i) ?? null,
    });
  }
  return slots;
}

/** The quarters with a consensus or an actual, from a fiscal year on. */
export function surprisesFrom(
  surprises: Surprise[],
  fromFiscalYear: number | null
): Surprise[] {
  return surprises.filter(
    s =>
      (s.estimate !== null || s.actual !== null) &&
      (fromFiscalYear === null || s.fiscal_year >= fromFiscalYear)
  );
}

/** Beats and misses of the last quarters with both figures. */
export function beatSummary(
  surprises: Surprise[],
  last = 8
): { beats: number; misses: number; count: number } | null {
  const both = surprises
    .filter(s => s.estimate !== null && s.actual !== null)
    .slice(-last);
  if (both.length === 0) return null;
  return {
    beats: both.filter(s => (s.actual as number) > (s.estimate as number))
      .length,
    misses: both.filter(s => (s.actual as number) < (s.estimate as number))
      .length,
    count: both.length,
  };
}

/** The company's own EPS the provider's actual follows, where it says which. */
export function ownEps(
  surprise: Surprise
): { value: number; label: string } | null {
  if (surprise.basis === "gaap" && surprise.eps_diluted !== null) {
    return { value: surprise.eps_diluted, label: "GAAP diluted EPS" };
  }
  if (surprise.basis === "adjusted" && surprise.non_gaap_eps_diluted !== null) {
    return {
      value: surprise.non_gaap_eps_diluted,
      label: "non-GAAP diluted EPS",
    };
  }
  return null;
}

export interface EstimatesView {
  /** The day the consensus is read as of; null is the last stored. */
  asOf: string | null;
  metric: "eps" | "revenue";
  /** The period whose history is drawn; null is the first ahead. */
  period: PeriodKey | null;
  /** Years of surprises shown; null is all of them. */
  years: number | null;
}

export const DEFAULT_ESTIMATES_VIEW: EstimatesView = {
  asOf: null,
  metric: "eps",
  period: null,
  years: 10,
};

export const SURPRISE_YEARS: Array<{ years: number | null; label: string }> = [
  { years: 5, label: "5Y" },
  { years: 10, label: "10Y" },
  { years: null, label: "All" },
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function readEstimatesView(search: string): EstimatesView {
  const params = new URLSearchParams(search);
  const asOf = params.get("as_of") ?? "";
  const period = params.get("period") ?? "";
  const years = params.get("years");
  return {
    asOf: DAY.test(asOf) ? asOf : null,
    metric: params.get("metric") === "revenue" ? "revenue" : "eps",
    period:
      period === LONG_TERM || parsePeriodKey(period) !== null ? period : null,
    years:
      years === "all"
        ? null
        : SURPRISE_YEARS.some(r => String(r.years) === years)
          ? Number(years)
          : DEFAULT_ESTIMATES_VIEW.years,
  };
}

/** The query for a view, leaving out what is the default; other keys stay. */
export function writeEstimatesView(
  search: string,
  view: EstimatesView
): string {
  const params = new URLSearchParams(search);
  const set = (name: string, value: string | null, fallback: string | null) => {
    if (value === fallback || value === null) params.delete(name);
    else params.set(name, value);
  };
  set("as_of", view.asOf, null);
  set("metric", view.metric, DEFAULT_ESTIMATES_VIEW.metric);
  set("period", view.period, null);
  set(
    "years",
    view.years === null ? "all" : String(view.years),
    String(DEFAULT_ESTIMATES_VIEW.years)
  );
  return params.toString();
}
