import { API_BASE_URL } from "@/lib/services/api-base";

/**
 * Daily share prices (stonks-ai's `/prices` endpoints). Bars are stored as
 * traded and adjusted when read, so the basis is a request parameter.
 */

/** The window presets, back from the listing's last bar. */
export const PRICE_RANGES = [
  "1w",
  "1m",
  "3m",
  "6m",
  "ytd",
  "1y",
  "5y",
  "all",
] as const;
export type PriceRange = (typeof PRICE_RANGES)[number];

/**
 * `split`: on today's share count, so splits leave no step (the default).
 * `total`: dividends reinvested as well. `none`: as traded on the day.
 */
export type PriceAdjustment = "split" | "total" | "none";

export type PriceInterval = "1d" | "1w" | "1mo" | "3mo" | "1y";

/** One bar: a trading day, or a week, month, quarter or year of them. */
export interface PriceBar {
  /** Its last trading day, so a week still running ends where it is. */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PriceSeries {
  /** The listing served; another listing of the company when asked for one without prices. */
  ticker: string;
  requested: string;
  company_id: number;
  exchange: string;
  currency: string | null;
  source: string;
  range: PriceRange | null;
  start: string;
  end: string;
  interval: PriceInterval;
  adjustment: PriceAdjustment;
  /** The close before `start`, on the same basis: the range's baseline. */
  previous_close: number | null;
  final_through: string | null;
  bars: PriceBar[];
}

export interface LatestPrice {
  ticker: string;
  requested: string;
  company_id: number;
  currency: string | null;
  date: string;
  close: number;
  previous_date: string | null;
  /** On the share count of `date`, so a split day shows the day's move. */
  previous_close: number | null;
  change: number | null;
  change_percent: number | null;
  /** A session still running: after the provider's last final day. */
  provisional: boolean;
}

/** A closed fiscal quarter or year, on the keys of `/kpis` and `/financials`. */
export interface PeriodPrice {
  fiscal_year: number;
  /** Null for a year. */
  fiscal_quarter: number | null;
  period_start: string;
  period_end: string;
  /** The last trading day on or before `period_end`. */
  close_date: string;
  close: number;
  average_close: number;
  high: number;
  low: number;
  volume: number;
  trading_days: number;
}

export interface PeriodPrices {
  ticker: string;
  requested: string;
  company_id: number;
  currency: string | null;
  granularity: "quarterly" | "yearly";
  adjustment: PriceAdjustment;
  periods: PeriodPrice[];
}

export type PriceEventKind = "earnings" | "filing" | "split" | "dividend";

/** A date a price chart marks, placed in the company's fiscal calendar. */
export interface PriceEvent {
  date: string;
  kind: PriceEventKind;
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  label: string;
  form_type?: string | null;
  new_shares?: number | null;
  old_shares?: number | null;
  /** A dividend per share, as paid. */
  amount?: number | null;
  url?: string | null;
}

export interface PriceQuery {
  ticker: string;
  /** Ignored when `start` or `end` is set. */
  range?: PriceRange;
  start?: string;
  end?: string;
  interval?: PriceInterval | "auto";
  maxPoints?: number;
  adjustment?: PriceAdjustment;
}

/** The response's rows are arrays under `columns`; this reads them by name. */
function toBars(columns: string[], rows: unknown[][]): PriceBar[] {
  const at = (name: string) => columns.indexOf(name);
  const [d, o, h, l, c, v] = [
    at("date"),
    at("open"),
    at("high"),
    at("low"),
    at("close"),
    at("volume"),
  ];
  return rows.map(row => {
    const close = Number(row[c]);
    return {
      date: String(row[d]),
      open: o < 0 ? close : Number(row[o]),
      high: h < 0 ? close : Number(row[h]),
      low: l < 0 ? close : Number(row[l]),
      close,
      volume: v < 0 ? 0 : Number(row[v]),
    };
  });
}

async function getJson<T>(url: URL, what: string): Promise<T> {
  const response = await fetch(url.toString());
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      // The status text stands.
    }
    throw new Error(`Failed to load ${what}: ${detail}`);
  }
  return (await response.json()) as T;
}

export class PricesService {
  /** Bars for a chart: a preset or any start and end, rolled up to `maxPoints`. */
  static async getPrices(query: PriceQuery): Promise<PriceSeries> {
    const url = new URL(`${API_BASE_URL}/prices/`);
    url.searchParams.set("ticker", query.ticker);
    if (query.start || query.end) {
      if (query.start) url.searchParams.set("start", query.start);
      if (query.end) url.searchParams.set("end", query.end);
    } else if (query.range) {
      url.searchParams.set("range", query.range);
    }
    if (query.interval) url.searchParams.set("interval", query.interval);
    if (query.maxPoints) {
      url.searchParams.set("max_points", String(query.maxPoints));
    }
    if (query.adjustment) url.searchParams.set("adjustment", query.adjustment);
    const raw = await getJson<
      Omit<PriceSeries, "bars"> & { columns: string[]; bars: unknown[][] }
    >(url, "prices");
    const { columns, bars, ...rest } = raw;
    return { ...rest, bars: toBars(columns, bars) };
  }

  /** The last close of each ticker, and its change from the close before. */
  static async getLatest(tickers: string[]): Promise<LatestPrice[]> {
    const url = new URL(`${API_BASE_URL}/prices/latest`);
    url.searchParams.set("tickers", tickers.join(","));
    return getJson<LatestPrice[]>(url, "the latest prices");
  }

  /** Price per closed fiscal quarter or year. */
  static async getPeriods(
    ticker: string,
    granularity: "quarterly" | "yearly",
    adjustment: PriceAdjustment = "split"
  ): Promise<PeriodPrices> {
    const url = new URL(`${API_BASE_URL}/prices/periods`);
    url.searchParams.set("ticker", ticker);
    url.searchParams.set("granularity", granularity);
    url.searchParams.set("adjustment", adjustment);
    return getJson<PeriodPrices>(url, "prices per fiscal period");
  }

  /** Releases, filings, splits and dividends, for a chart's markers. */
  static async getEvents(
    ticker: string,
    start?: string,
    end?: string
  ): Promise<PriceEvent[]> {
    const url = new URL(`${API_BASE_URL}/prices/events`);
    url.searchParams.set("ticker", ticker);
    if (start) url.searchParams.set("start", start);
    if (end) url.searchParams.set("end", end);
    const body = await getJson<{ events: PriceEvent[] }>(url, "price events");
    return body.events;
  }
}
