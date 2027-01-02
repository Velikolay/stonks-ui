import type { PriceRange } from "@/lib/services/prices";
import type {
  DailyBasis,
  DailyRatios,
  RatioBasis,
  RatioCategory,
  RatioDefinition,
  RatioGap,
  RatioGranularity,
  RatioSeries,
  RatioStats,
  RatioUnit,
  RatioValue,
} from "@/lib/services/ratios";

/**
 * What the ratios page computes from the API's responses. No React and no
 * runtime imports, so it runs anywhere (a Node script can import it).
 */

/** The page's sections, in order: the catalog puts each ratio in one. */
export const SECTIONS: Array<{ key: RatioCategory; title: string }> = [
  { key: "valuation", title: "Valuation at each period's end" },
  { key: "profitability", title: "Profitability" },
  { key: "returns", title: "Returns" },
  { key: "growth", title: "Growth" },
  { key: "cash_flow", title: "Cash flow" },
  { key: "leverage", title: "Leverage" },
  { key: "liquidity", title: "Liquidity" },
  { key: "efficiency", title: "Efficiency" },
  { key: "per_share", title: "Per share" },
  { key: "payout", title: "Payout" },
];

/**
 * The page's timeline. A card draws its ratio at the span the timeline
 * names where the ratio is computed for it, and else at the other span that
 * ends each quarter: a balance (debt to equity) has no trailing twelve
 * months, so the TTM timeline draws it at each quarter's end, and a return
 * has no single quarter, so the quarterly timeline draws its TTM.
 */
export type Timeline = RatioGranularity;

export const TIMELINE_NAMES: Record<Timeline, string> = {
  quarterly: "Quarters",
  ttm: "TTM",
  yearly: "Years",
};

/** What a card's span is called beside its value. */
export const GRANULARITY_NAMES: Record<RatioGranularity, string> = {
  quarterly: "Quarter",
  ttm: "Trailing twelve months",
  yearly: "Fiscal year",
};

export function cardGranularity(
  definition: Pick<RatioDefinition, "granularities">,
  timeline: Timeline
): RatioGranularity | null {
  const has = (g: RatioGranularity) => definition.granularities.includes(g);
  if (has(timeline)) return timeline;
  if (timeline === "ttm" && has("quarterly")) return "quarterly";
  if (timeline === "quarterly" && has("ttm")) return "ttm";
  return null;
}

/** A period's place on its timeline: quarters by fiscal year × 4, years by year. */
export function periodOrder(fiscalYear: number, fiscalQuarter: number): number {
  return fiscalQuarter > 0 ? fiscalYear * 4 + fiscalQuarter - 1 : fiscalYear;
}

/** The period one year before, on the same timeline. */
export function yearBefore(
  order: number,
  granularity: RatioGranularity
): number {
  return granularity === "yearly" ? order - 1 : order - 4;
}

/** One drawn point: the value on the basis shown. */
export interface RatioPoint {
  order: number;
  fiscalYear: number;
  /** 0 for a year. */
  fiscalQuarter: number;
  periodEnd: string | null;
  value: number;
  currency: string | null;
  approximate: boolean;
  /** The other basis's value, where it differs: shown in the tooltip. */
  other: number | null;
}

/**
 * The figures a market ratio reads from a stand-in on a daily base, in
 * words, or none. An API before `approximate_ratios` flagged only shares
 * outstanding from the weighted average count, for every ratio.
 */
export function approximateFigures(
  base: {
    approximate: boolean;
    approximate_ratios?: Record<string, string[]>;
  },
  ratio: string
): string[] {
  if (base.approximate_ratios) return base.approximate_ratios[ratio] ?? [];
  return base.approximate ? ["shares outstanding"] : [];
}

/** The text an approximate period value carries: its inputs say which. */
export const APPROXIMATE_PERIOD =
  "an input stands in for a figure the company does not print";

/** Restated is the API's `value`; as first printed is `original_value`. */
export function valueOn(value: RatioValue, basis: RatioBasis): number | null {
  return basis === "original" ? value.original_value : value.value;
}

/** Whether two figures differ beyond float noise. */
function differs(a: number, b: number): boolean {
  return Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * A series' points on the basis shown, from `fromFiscalYear` on (null: all
 * of it). A period with no first print is left out as first printed, as
 * `/financials` leaves it out.
 */
export function pointsOf(
  series: RatioSeries,
  basis: RatioBasis,
  fromFiscalYear: number | null
): RatioPoint[] {
  return series.values
    .filter(v => fromFiscalYear === null || v.fiscal_year >= fromFiscalYear)
    .flatMap(v => {
      const value = valueOn(v, basis);
      if (value === null || !Number.isFinite(value)) return [];
      const otherBasis = basis === "original" ? v.value : v.original_value;
      return [
        {
          order: periodOrder(v.fiscal_year, v.fiscal_quarter),
          fiscalYear: v.fiscal_year,
          fiscalQuarter: v.fiscal_quarter,
          periodEnd: v.period_end,
          value,
          currency: v.currency,
          approximate: v.approximate,
          other:
            otherBasis !== null && differs(otherBasis, value)
              ? otherBasis
              : null,
        },
      ];
    })
    .sort((a, b) => a.order - b.order);
}

/**
 * Every period from the first point to the last, on the series' timeline,
 * so a period with no value is a gap in the chart rather than skipped.
 */
export function ordersBetween(points: RatioPoint[]): number[] {
  if (!points.length) return [];
  const first = points[0].order;
  const last = points[points.length - 1].order;
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** A period order back to its fiscal year and quarter. */
export function periodOfOrder(
  order: number,
  granularity: RatioGranularity
): { fiscalYear: number; fiscalQuarter: number } {
  if (granularity === "yearly") return { fiscalYear: order, fiscalQuarter: 0 };
  return { fiscalYear: Math.floor(order / 4), fiscalQuarter: (order % 4) + 1 };
}

/** The ratios of a section that the catalog orders, each with its card's span. */
export interface CardSpec {
  definition: RatioDefinition;
  granularity: RatioGranularity;
  series: RatioSeries | null;
}

/**
 * Each section's cards on a timeline: the ratios with a value in the range,
 * in the catalog's order. The section names the rest rather than drawing
 * empty cards: those only the Years timeline has a value of (a CAGR, a 20-F
 * filer's returns), and those with none on any.
 */
export function sectionsOf(
  catalog: RatioDefinition[],
  byGranularity: Partial<Record<RatioGranularity, RatioSeries[]>>,
  timeline: Timeline,
  basis: RatioBasis,
  fromFiscalYear: number | null
): Array<{
  key: RatioCategory;
  title: string;
  cards: CardSpec[];
  yearlyOnly: RatioDefinition[];
  missing: RatioDefinition[];
}> {
  const index = new Map<string, RatioSeries>();
  for (const [granularity, list] of Object.entries(byGranularity)) {
    for (const series of list ?? []) {
      index.set(`${granularity}:${series.ratio}`, series);
    }
  }
  return SECTIONS.map(section => {
    const cards: CardSpec[] = [];
    const yearlyOnly: RatioDefinition[] = [];
    const missing: RatioDefinition[] = [];
    const has = (granularity: RatioGranularity, key: string) => {
      const series = index.get(`${granularity}:${key}`);
      return Boolean(series && pointsOf(series, basis, fromFiscalYear).length);
    };
    const definitions = catalog
      .filter(d => d.category === section.key)
      .sort((a, b) => a.display_order - b.display_order);
    for (const definition of definitions) {
      const granularity = cardGranularity(definition, timeline);
      if (granularity && has(granularity, definition.key)) {
        const series = index.get(`${granularity}:${definition.key}`) ?? null;
        cards.push({ definition, granularity, series });
      } else if (timeline !== "yearly" && has("yearly", definition.key)) {
        yearlyOnly.push(definition);
      } else {
        missing.push(definition);
      }
    }
    return { ...section, cards, yearlyOnly, missing };
  }).filter(s => s.cards.length || s.yearlyOnly.length || s.missing.length);
}

/** The view, kept in the URL so it can be linked to. */
export interface RatiosView {
  timeline: Timeline;
  /** Years of history shown; null is all of it. */
  years: number | null;
  basis: RatioBasis;
  /** The market ratio the daily chart draws. */
  daily: string;
  dailyRange: PriceRange;
  dailyBasis: DailyBasis;
  /** Whether the daily chart draws the ratio's trailing or forward twin beside it. */
  compare: boolean;
}

/**
 * Each trailing market ratio and its forward twin, both ways: the daily
 * chart draws one beside the other, so a P/E reads against what the
 * analysts expect the next twelve months to earn.
 */
export const COUNTERPARTS: Readonly<Record<string, string>> = {
  pe: "forward_pe",
  forward_pe: "pe",
  ps: "forward_ps",
  forward_ps: "ps",
  ev_sales: "forward_ev_sales",
  forward_ev_sales: "ev_sales",
};

export const DEFAULT_VIEW: RatiosView = {
  timeline: "ttm",
  years: 10,
  basis: "restated",
  daily: "pe",
  dailyRange: "5y",
  dailyBasis: "as_known",
  compare: true,
};

export const YEAR_RANGES: Array<{ label: string; years: number | null }> = [
  { label: "5 years", years: 5 },
  { label: "10 years", years: 10 },
  { label: "All", years: null },
];

const TIMELINES: readonly string[] = ["quarterly", "ttm", "yearly"];
const RANGES: readonly string[] = [
  "1w",
  "1m",
  "3m",
  "6m",
  "ytd",
  "1y",
  "5y",
  "all",
];
const KEY = /^[a-z0-9_]{1,40}$/;

/** The view a URL's query asks for; anything unknown is the default. */
export function readView(search: string): RatiosView {
  const params = new URLSearchParams(search);
  const timeline = params.get("timeline") ?? "";
  const years = params.get("years");
  const daily = params.get("ratio") ?? "";
  const dailyRange = params.get("range") ?? "";
  return {
    timeline: TIMELINES.includes(timeline)
      ? (timeline as Timeline)
      : DEFAULT_VIEW.timeline,
    years:
      years === "all"
        ? null
        : YEAR_RANGES.some(r => String(r.years) === years)
          ? Number(years)
          : DEFAULT_VIEW.years,
    basis: params.get("basis") === "original" ? "original" : "restated",
    daily: KEY.test(daily) ? daily : DEFAULT_VIEW.daily,
    dailyRange: RANGES.includes(dailyRange)
      ? (dailyRange as PriceRange)
      : DEFAULT_VIEW.dailyRange,
    dailyBasis:
      params.get("daily_basis") === "restated" ? "restated" : "as_known",
    compare: params.get("compare") !== "0",
  };
}

/** The query for a view, leaving out what is the default; other keys stay. */
export function writeView(search: string, view: RatiosView): string {
  const params = new URLSearchParams(search);
  const set = (name: string, value: string, fallback: string) => {
    if (value === fallback) params.delete(name);
    else params.set(name, value);
  };
  set("timeline", view.timeline, DEFAULT_VIEW.timeline);
  set(
    "years",
    view.years === null ? "all" : String(view.years),
    String(DEFAULT_VIEW.years)
  );
  set("basis", view.basis, DEFAULT_VIEW.basis);
  set("ratio", view.daily, DEFAULT_VIEW.daily);
  set("range", view.dailyRange, DEFAULT_VIEW.dailyRange);
  set("daily_basis", view.dailyBasis, DEFAULT_VIEW.dailyBasis);
  set("compare", view.compare ? "1" : "0", DEFAULT_VIEW.compare ? "1" : "0");
  return params.toString();
}

/** The first fiscal year a range of years shows, back from the latest. */
export function fromYear(
  latestFiscalYear: number | null,
  years: number | null
): number | null {
  if (years === null || latestFiscalYear === null) return null;
  return latestFiscalYear - years + 1;
}

/** The latest fiscal year any series holds. */
export function latestYearOf(
  byGranularity: Partial<Record<RatioGranularity, RatioSeries[]>>
): number | null {
  let latest: number | null = null;
  for (const list of Object.values(byGranularity)) {
    for (const series of list ?? []) {
      for (const v of series.values) {
        if (latest === null || v.fiscal_year > latest) latest = v.fiscal_year;
      }
    }
  }
  return latest;
}

const STEPS: Array<[number, string]> = [
  [1e12, "T"],
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

/** Fixed decimals without trailing zeros: 1.50 is 1.5, 350 stays 350. */
function trimmed(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

/** "$", "NT$", "€": the symbol a currency is written with, else its code. */
export function currencySymbol(currency: string | null): string {
  if (!currency) return "";
  try {
    const part = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find(p => p.type === "currency");
    const symbol = part?.value ?? currency;
    // A narrow symbol shared by several currencies ($ for TWD) is ambiguous.
    if (currency === "TWD") return "NT$";
    return symbol;
  } catch {
    return `${currency} `;
  }
}

/** A multiple: two decimals under 10 (1.87×), one under 100 (28.6×), none above. */
function multiple(value: number, axis: boolean): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return `${axis ? trimmed(value, digits) : value.toFixed(digits)}×`;
}

/**
 * A ratio as a release would write it: 46.21%, 28.6×, 45 days, $5.02T,
 * $3.12 a share. `axis` drops trailing zeros, for tick labels.
 */
export function formatRatio(
  value: number,
  unit: RatioUnit,
  currency: string | null = null,
  options: { axis?: boolean } = {}
): string {
  const axis = options.axis ?? false;
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  switch (unit) {
    case "percent":
      return `${sign}${axis ? trimmed(abs, 1) : abs.toFixed(abs >= 1000 ? 0 : 2)}%`;
    case "multiple":
      return `${sign}${multiple(abs, axis)}`;
    case "days":
      return `${sign}${trimmed(abs, axis ? 0 : 1)}${axis ? "" : " days"}`;
    case "per_share":
      return `${sign}${currencySymbol(currency ?? "USD")}${axis ? trimmed(abs, 2) : abs.toFixed(2)}`;
    case "currency": {
      const symbol = currencySymbol(currency ?? "USD");
      for (const [size, suffix] of STEPS) {
        if (abs >= size) {
          const scaled = abs / size;
          const digits = axis ? (scaled >= 10 ? 0 : 1) : scaled >= 100 ? 1 : 2;
          return `${sign}${symbol}${axis ? trimmed(scaled, digits) : scaled.toFixed(digits)}${suffix}`;
        }
      }
      return `${sign}${symbol}${trimmed(abs, 2)}`;
    }
    default:
      return `${sign}${trimmed(abs, 2)}`;
  }
}

/**
 * The change from `before` to `now`: percentage points for a percentage (a
 * margin from 44.1% to 46.2% moved 2.1 points), days for days, a percent
 * change otherwise. Null where a percent change says nothing (from zero or
 * below, or across a sign).
 */
export function formatRatioChange(
  now: number,
  before: number,
  unit: RatioUnit
): string | null {
  const sign = (x: number) => (x >= 0 ? "+" : "−");
  if (unit === "percent") {
    const points = now - before;
    return `${sign(points)}${trimmed(Math.abs(points), 1)} pts`;
  }
  if (unit === "days") {
    const days = now - before;
    return `${sign(days)}${trimmed(Math.abs(days), 1)} days`;
  }
  if (before <= 0 || now < 0) return null;
  const change = ((now - before) / before) * 100;
  return `${sign(change)}${trimmed(Math.abs(change), 1)}%`;
}

/** Growth and amounts are bars, around zero; levels are a line. */
export function drawnAsBars(
  definition: Pick<RatioDefinition, "category" | "unit">
): boolean {
  return definition.category === "growth" || definition.unit === "currency";
}

/** A daily series' points: each sampled day's value, nulls kept as gaps. */
export function dailyPoints(
  daily: DailyRatios,
  key: string
): Array<{ date: string; value: number | null }> {
  return daily.rows.map(row => ({
    date: row.date,
    value: row.values[key] ?? null,
  }));
}

/**
 * Where the daily chart's reference lines sit: the window's median and the
 * band of its middle half (first to third quartile), where the API serves
 * quartiles, and its mean.
 */
export interface Reference {
  mean: number | null;
  median: number | null;
  band: [number, number] | null;
}

export function referenceOf(stats: RatioStats | null | undefined): Reference {
  if (!stats) return { mean: null, median: null, band: null };
  const band =
    stats.p25 !== undefined &&
    stats.p25 !== null &&
    stats.p75 !== undefined &&
    stats.p75 !== null
      ? ([stats.p25, stats.p75] as [number, number])
      : null;
  return { mean: stats.mean, median: stats.median, band };
}

/**
 * Where the daily chart's value axis stops: a ratio whose denominator neared
 * zero spikes (AMD's five-year P/E of 1,639 in a window whose middle half
 * is 76 to 178), and an axis to the spike flattens every other day. Where
 * the window runs more than four and a half interquartile ranges beyond a
 * quartile, the axis stops at three and the spike runs off the edge. Null
 * bounds leave the axis to the data; without quartiles there is no cut.
 */
export interface AxisBounds {
  min: number | null;
  max: number | null;
}

export function axisBounds(stats: RatioStats | null | undefined): AxisBounds {
  const reference = referenceOf(stats);
  if (!stats || !reference.band) return { min: null, max: null };
  const [low, high] = reference.band;
  const reach = 3 * Math.max(high - low, Math.abs(high) * 0.05);
  // A spike only a little past the line costs the chart little height,
  // and cutting it would hide its days for nothing (Costco's 107× beside a
  // cut at 103×): cut only where it runs half as far again.
  const far = 1.5 * reach;
  const max =
    stats.max !== null && stats.max > high + far ? high + reach : null;
  const min = stats.min !== null && stats.min < low - far ? low - reach : null;
  return { min, max };
}

/**
 * The run with no value a sampled day falls in, for one ratio: null where
 * the day has a value, or the API serves no gaps.
 */
export function gapOn(
  daily: DailyRatios,
  key: string,
  date: string
): RatioGap | null {
  for (const gap of daily.gaps?.[key] ?? []) {
    if (gap.start <= date && date <= gap.end) return gap;
  }
  return null;
}

/**
 * Why a day has no value, as the tooltip says it: "No P/E: trailing EPS at
 * or below zero" for Amazon's days after its 2022 loss.
 */
export function noValueText(gap: RatioGap | null, label: string): string {
  if (gap?.reason === "not_positive") {
    return `No ${label}: ${gap.figures ?? "the figure it divides by"} at or below zero`;
  }
  if (gap?.reason === "no_figure") {
    return `No ${label}: nothing to divide by that day (no results yet, or no consensus seen in the 120 days before)`;
  }
  return `No ${label}: no figures yet, or a denominator at or below zero`;
}

/** A label that fits over a shaded stretch: "Trailing EPS ≤ 0". */
const SHADE_LABEL_UP_TO = 24;

/**
 * A stretch the ratio means nothing on, as a range of the chart's sampled
 * days: a run of days whose figure it needs above zero was not (a P/E over a
 * trailing loss), widened to the days with a value either side, so the
 * shade covers the break in the line and a run of one day still shows.
 */
export interface ShadedRun {
  from: string;
  to: string;
  /** Sampled days in the run, which decides whether its label fits. */
  days: number;
  label: string;
}

export function notPositiveRuns(
  daily: DailyRatios,
  key: string,
  dates: string[]
): ShadedRun[] {
  const out: ShadedRun[] = [];
  for (const gap of daily.gaps?.[key] ?? []) {
    if (gap.reason !== "not_positive") continue;
    const first = dates.indexOf(gap.start);
    const last = dates.indexOf(gap.end);
    if (first < 0 || last < first) continue;
    const figures = gap.figures ?? "";
    const label =
      figures && figures.length <= SHADE_LABEL_UP_TO
        ? `${figures[0].toUpperCase()}${figures.slice(1)} ≤ 0`
        : "Not meaningful";
    out.push({
      from: dates[Math.max(0, first - 1)],
      to: dates[Math.min(dates.length - 1, last + 1)],
      days: last - first + 1,
      label,
    });
  }
  return out;
}

/** Whether a value is drawn past the value axis that `bounds` cut. */
export function offScaleSide(
  value: number | null,
  bounds: AxisBounds
): "above" | "below" | null {
  if (value === null) return null;
  if (bounds.max !== null && value > bounds.max) return "above";
  if (bounds.min !== null && value < bounds.min) return "below";
  return null;
}

/**
 * A run of days drawn past the axis that `axisBounds` cut (Amazon's P/E of
 * 251× to 322× in May to July 2023, past a five-year axis that stops at
 * 204×): the line leaves the chart there, so the chart pins the run to the
 * edge and marks its furthest value.
 */
export interface OffScaleRun {
  side: "above" | "below";
  start: number;
  end: number;
  /** The index and value furthest past the edge. */
  peakIndex: number;
  peak: number;
}

export function offScaleRuns(
  values: Array<number | null>,
  bounds: AxisBounds
): OffScaleRun[] {
  const out: OffScaleRun[] = [];
  values.forEach((value, index) => {
    const side = offScaleSide(value, bounds);
    if (side === null || value === null) return;
    const last = out[out.length - 1];
    if (last && last.side === side && last.end === index - 1) {
      last.end = index;
      const further = side === "above" ? value > last.peak : value < last.peak;
      if (further) {
        last.peak = value;
        last.peakIndex = index;
      }
    } else {
      out.push({
        side,
        start: index,
        end: index,
        peakIndex: index,
        peak: value,
      });
    }
  });
  return out;
}

/**
 * Which runs past the axis get their furthest value written beside the
 * edge: the furthest first, then each run at least `share` of the window's
 * days from every one labelled before, over every line drawn, so Amazon's
 * 2012-2016 runs (3,151×, 1,424×, 869×, the forward P/E's 557×) do not
 * print over each other. The others keep their marker.
 */
export function labelledPeaks(
  lines: OffScaleRun[][],
  days: number,
  share = 0.08
): Array<Set<number>> {
  const apart = Math.max(1, Math.round(days * share));
  const all = lines.flatMap((runs, line) => runs.map(run => ({ run, line })));
  all.sort((a, b) => Math.abs(b.run.peak) - Math.abs(a.run.peak));
  const placed: number[] = [];
  const out = lines.map(() => new Set<number>());
  for (const { run, line } of all) {
    if (placed.every(at => Math.abs(at - run.peakIndex) >= apart)) {
      placed.push(run.peakIndex);
      out[line].add(run.peakIndex);
    }
  }
  return out;
}

/** Each value past the axis held at the edge it passed, the others null. */
export function pinnedToEdge(
  values: Array<number | null>,
  bounds: AxisBounds
): Array<number | null> {
  return values.map(value => {
    const side = offScaleSide(value, bounds);
    if (side === "above") return bounds.max;
    if (side === "below") return bounds.min;
    return null;
  });
}

/**
 * "At or above its level on 90% of the window's days": where the latest sits in
 * the window, which is what a valuation chart is read for.
 */
export function percentileText(
  percentile: number | null | undefined
): string | null {
  if (percentile === null || percentile === undefined) return null;
  const rounded = Math.round(percentile);
  if (rounded >= 100) return "the highest of the window";
  if (rounded <= 0) return "the lowest of the window";
  return `at or above its level on ${rounded}% of the window's days`;
}

/** The new periods the daily chart marks: a base whose fiscal period changed. */
export function newPeriods(
  daily: DailyRatios
): Array<{ date: string; fiscalYear: number; fiscalQuarter: number }> {
  const out: Array<{
    date: string;
    fiscalYear: number;
    fiscalQuarter: number;
  }> = [];
  let last: string | null = null;
  for (const base of daily.bases) {
    const key = `${base.fiscal_year}:${base.fiscal_quarter}`;
    if (last !== null && key !== last) {
      out.push({
        date: base.effective_date,
        fiscalYear: base.fiscal_year,
        fiscalQuarter: base.fiscal_quarter,
      });
    }
    last = key;
  }
  return out;
}
