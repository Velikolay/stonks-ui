import type {
  PeriodPrice,
  PriceAdjustment,
  PriceBar,
  PriceEvent,
  PriceEventKind,
  PriceInterval,
  PriceRange,
  PriceSeries,
} from "@/lib/services/prices";

/**
 * What the price page and the price lines on the fiscal charts compute from
 * the API's responses. No React and no runtime imports, so it runs anywhere.
 */

/** How the price is drawn. */
export type PriceForm = "line" | "candles";

/** The page's view, kept in the URL so it can be linked to. */
export interface PriceView {
  range: PriceRange;
  /** A custom window; either replaces `range`. */
  start: string | null;
  end: string | null;
  adjustment: PriceAdjustment;
  form: PriceForm;
  /** A log price axis: equal moves in percent look equal, over decades too. */
  log: boolean;
}

export const DEFAULT_VIEW: PriceView = {
  range: "1y",
  start: null,
  end: null,
  adjustment: "split",
  form: "line",
  log: false,
};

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
const ADJUSTMENTS: readonly string[] = ["split", "total", "none"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The view a URL's query asks for; anything unknown is the default. */
export function readView(search: string): PriceView {
  const params = new URLSearchParams(search);
  const range = params.get("range") ?? "";
  const adjustment = params.get("basis") ?? "";
  const date = (name: string) => {
    const value = params.get(name);
    return value && ISO_DATE.test(value) ? value : null;
  };
  return {
    range: RANGES.includes(range) ? (range as PriceRange) : DEFAULT_VIEW.range,
    start: date("start"),
    end: date("end"),
    adjustment: ADJUSTMENTS.includes(adjustment)
      ? (adjustment as PriceAdjustment)
      : DEFAULT_VIEW.adjustment,
    form: params.get("chart") === "candles" ? "candles" : "line",
    log: params.get("scale") === "log",
  };
}

/** The query for a view, leaving out what is the default; other keys stay. */
export function writeView(search: string, view: PriceView): string {
  const params = new URLSearchParams(search);
  const custom = view.start !== null || view.end !== null;
  const set = (name: string, value: string | null, fallback: string | null) => {
    if (value === null || value === fallback) params.delete(name);
    else params.set(name, value);
  };
  set("range", custom ? null : view.range, DEFAULT_VIEW.range);
  set("start", view.start, null);
  set("end", view.end, null);
  set("basis", view.adjustment, DEFAULT_VIEW.adjustment);
  set("chart", view.form, DEFAULT_VIEW.form);
  set("scale", view.log ? "log" : null, null);
  return params.toString();
}

/** The change over the window: from the close before it to the last close. */
export interface RangeChange {
  from: number;
  to: number;
  change: number;
  percent: number;
}

export function rangeChange(series: PriceSeries): RangeChange | null {
  const last = series.bars[series.bars.length - 1];
  if (!last) return null;
  // The first bar's open stands in for a listing's first day, with no close
  // before it.
  const from = series.previous_close ?? series.bars[0].open;
  if (!from) return null;
  const change = last.close - from;
  return { from, to: last.close, change, percent: (change / from) * 100 };
}

/**
 * Each event on the bar that holds it: a bar covers the days after the bar
 * before, up to its own date, so a weekly or monthly bar gathers its events.
 * An event outside the window, or of a kind not shown, is left out.
 */
export function eventsByBar(
  bars: PriceBar[],
  events: PriceEvent[],
  start: string,
  kinds: ReadonlySet<PriceEventKind>
): PriceEvent[][] {
  const placed: PriceEvent[][] = bars.map(() => []);
  if (!bars.length) return placed;
  const sorted = events
    .filter(e => kinds.has(e.kind) && e.date >= start)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let index = 0;
  for (const event of sorted) {
    while (index < bars.length && bars[index].date < event.date) index += 1;
    if (index === bars.length) break;
    placed[index].push(event);
  }
  return placed;
}

/**
 * Period prices by the KPI timeline's period order: fiscal year × 4 +
 * quarter - 1 for a quarter, the fiscal year for a year. A half on the
 * quarterly timeline sits at its second or fourth quarter, whose close is
 * the half's.
 */
export function pricesByOrder(
  periods: PeriodPrice[]
): Map<number, PeriodPrice> {
  return new Map(
    periods.map(p => [
      p.fiscal_quarter
        ? p.fiscal_year * 4 + p.fiscal_quarter - 1
        : p.fiscal_year,
      p,
    ])
  );
}

/** The share price per fiscal period, drawn beside a fiscal chart. */
export interface PeriodPriceLine {
  /** By the chart's period order: `pricesByOrder`. */
  values: Map<number, PeriodPrice>;
  currency: string | null;
}

/** Period prices by fiscal year and quarter (0 for a year). */
export function priceKey(
  fiscalYear: number,
  fiscalQuarter: number | null | undefined
): string {
  return `${fiscalYear}:${fiscalQuarter ?? 0}`;
}

export function pricesByKey(periods: PeriodPrice[]): Map<string, PeriodPrice> {
  return new Map(
    periods.map(p => [priceKey(p.fiscal_year, p.fiscal_quarter), p])
  );
}

/** Whether the fiscal charts draw the share price: `price=1` in the URL. */
export function priceLineInUrl(search: string): boolean {
  return new URLSearchParams(search).get("price") === "1";
}

/** The query with the share price line on or off; other keys stay. */
export function withPriceLine(search: string, show: boolean): string {
  const params = new URLSearchParams(search);
  if (show) params.set("price", "1");
  else params.delete("price");
  return params.toString();
}

/** The share price per fiscal period, by `priceKey`: a statement chart's. */
export interface KeyedPriceLine {
  values: Map<string, PeriodPrice>;
  currency: string | null;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** An ISO date's parts, read as written: no time zone moves the day. */
function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y, m, d];
}

/** "Dec 24, 2026". */
export function dayLabel(date: string): string {
  const [y, m, d] = parts(date);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** What a bar covers, by its interval: its day, week, month, quarter or year. */
export function barLabel(date: string, interval: PriceInterval): string {
  const [y, m] = parts(date);
  switch (interval) {
    case "1w":
      return `Week to ${dayLabel(date)}`;
    case "1mo":
      return `${MONTHS[m - 1]} ${y}`;
    case "3mo": {
      const first = Math.floor((m - 1) / 3) * 3;
      return `${MONTHS[first]}–${MONTHS[first + 2]} ${y}`;
    }
    case "1y":
      return String(y);
    default:
      return dayLabel(date);
  }
}

export const INTERVAL_NAMES: Record<PriceInterval, string> = {
  "1d": "Daily",
  "1w": "Weekly",
  "1mo": "Monthly",
  "3mo": "Quarterly",
  "1y": "Yearly",
};

/** Days between two ISO dates. */
export function daysBetween(start: string, end: string): number {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000
  );
}

/**
 * The x axis's date labels, by how long the window is: days for a few
 * months, months for a few years, years beyond.
 */
export function axisDateFormatter(
  start: string,
  end: string
): (date: string) => string {
  const span = daysBetween(start, end);
  return date => {
    const [y, m, d] = parts(date);
    if (span <= 120) return `${MONTHS[m - 1]} ${d}`;
    if (span <= 3 * 366) return `${MONTHS[m - 1]} ${y}`;
    return String(y);
  };
}

/** The most date labels an axis gets before they are thinned. */
const MAX_AXIS_LABELS = 12;
const MONTH_STEPS = [1, 2, 3, 4, 6, 12];
const YEAR_STEPS = [1, 2, 5, 10, 20, 50];

/**
 * Which bars carry a date label: the first bar of each month, or of each
 * year past three years, on round steps (every quarter's first month, every
 * fifth year) so at most a dozen show. A first bar partway into its month or
 * year names a bucket mostly outside the window, and is left bare. Null for
 * a window of days, where each label is its own day.
 */
export function axisLabelIndexes(
  dates: string[],
  start: string,
  end: string
): Set<number> | null {
  const span = daysBetween(start, end);
  if (span <= 120) return null;
  const byYear = span > 3 * 366;
  const firsts = dates.flatMap((date, index) => {
    const [y, m, d] = parts(date);
    if (index > 0) {
      const [py, pm] = parts(dates[index - 1]);
      const same = byYear ? py === y : py === y && pm === m;
      return same ? [] : [{ index, bucket: byYear ? y : m - 1 }];
    }
    const early = byYear ? m === 1 && d <= 14 : d <= 7;
    return early ? [{ index, bucket: byYear ? y : m - 1 }] : [];
  });
  const steps = byYear ? YEAR_STEPS : MONTH_STEPS;
  const step =
    steps.find(s => firsts.length / s <= MAX_AXIS_LABELS) ??
    steps[steps.length - 1];
  return new Set(firsts.filter(f => f.bucket % step === 0).map(f => f.index));
}

/**
 * A price in its currency: two decimals from 1 up, four significant digits
 * below, so Apple's 1980s split-adjusted closes (0.0987) are not "0.10".
 */
export function formatPrice(value: number, currency: string | null): string {
  const digits =
    Math.abs(value) >= 1
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : { maximumSignificantDigits: 4 };
  try {
    return new Intl.NumberFormat("en-US", {
      style: currency ? "currency" : "decimal",
      currency: currency ?? undefined,
      ...digits,
    }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", digits).format(value);
  }
}

/** A price axis label: no more digits than the step needs. */
export function formatPriceAxis(
  value: number,
  currency: string | null
): string {
  // Compact only past where an axis step is thousands: "$1K" from 1,000
  // gave 1,000, 1,020 and 1,040 one label (Costco's month).
  if (Math.abs(value) >= 100_000) {
    return formatCompact(value, currency);
  }
  // An axis step needs no trailing zeros: "$100", "$12.5", "$0.01".
  const digits =
    Math.abs(value) >= 1
      ? { maximumFractionDigits: 2 }
      : { maximumSignificantDigits: 2 };
  try {
    return new Intl.NumberFormat("en-US", {
      style: currency ? "currency" : "decimal",
      currency: currency ?? undefined,
      minimumFractionDigits: 0,
      ...digits,
    }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", digits).format(value);
  }
}

function formatCompact(value: number, currency: string | null): string {
  try {
    return new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 1,
      ...(currency ? { style: "currency", currency } : {}),
    }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  }
}

/** Shares traded: "38.9M". */
export function formatVolume(value: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/** "+3.24 (+0.95%)", or with a minus sign for a fall. */
export function formatChange(
  change: number,
  percent: number,
  currency: string | null
): string {
  const sign = change > 0 ? "+" : change < 0 ? "−" : "";
  const amount = formatPrice(Math.abs(change), currency);
  return `${sign}${amount} (${sign}${formatPercent(Math.abs(percent))})`;
}

/** "0.95%", "26.24%"; past 1,000% the cents of a percent say nothing. */
export function formatPercent(percent: number): string {
  return Math.abs(percent) >= 1000
    ? `${Math.round(percent).toLocaleString("en-US")}%`
    : `${percent.toFixed(2)}%`;
}

/**
 * Whether a split falls inside the change over the window: as traded, the
 * change across it is the split's, not the market's. The change runs from
 * the close before the window, so a split on its first day counts; from a
 * listing's first day on, it runs from that day's open, so only a later one
 * does. A bar's date is its last day, so the window's start is the bound, not
 * the first bar's date: a weekly or monthly first bar can hold the split.
 */
export function splitInside(
  series: PriceSeries,
  events: PriceEvent[]
): boolean {
  if (!series.bars.length) return false;
  const fromBefore = series.previous_close !== null;
  return events.some(
    e =>
      e.kind === "split" &&
      (fromBefore ? e.date >= series.start : e.date > series.start) &&
      e.date <= series.end
  );
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The basis's name where the page says what it shows. */
export const ADJUSTMENT_NAMES: Record<PriceAdjustment, string> = {
  split: "Split-adjusted",
  total: "Total return",
  none: "As traded",
};

export const EVENT_KINDS: PriceEventKind[] = [
  "earnings",
  "filing",
  "split",
  "dividend",
];

export const EVENT_NAMES: Record<PriceEventKind, string> = {
  earnings: "Results",
  filing: "Filings",
  split: "Splits",
  dividend: "Dividends",
};

/** Shown at first: a filing comes a day after its release, so it stays off. */
export const DEFAULT_EVENT_KINDS: PriceEventKind[] = [
  "earnings",
  "split",
  "dividend",
];
