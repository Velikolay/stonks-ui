import { API_BASE_URL } from "@/lib/services/api-base";
import type { PriceInterval, PriceRange } from "@/lib/services/prices";

/**
 * Ratios (stonks-ai's `/ratios` endpoints): computed from the statements,
 * the KPIs and the prices. A period ratio has one value per fiscal quarter,
 * trailing twelve months or year; a market ratio divides a close by the
 * figures known that day, so it has a value every trading day as well.
 */

export type RatioFamily = "period" | "market";

/** A percent is in percent: 46.2, not 0.462. */
export type RatioUnit =
  | "percent"
  | "multiple"
  | "days"
  | "currency"
  | "per_share";

export type RatioGranularity = "quarterly" | "ttm" | "yearly";

export type RatioCategory =
  | "valuation"
  | "profitability"
  | "returns"
  | "growth"
  | "cash_flow"
  | "leverage"
  | "liquidity"
  | "efficiency"
  | "per_share"
  | "payout";

export interface RatioDefinition {
  key: string;
  label: string;
  category: RatioCategory;
  family: RatioFamily;
  unit: RatioUnit;
  /** The spans it is computed for: a balance has no trailing twelve months. */
  granularities: RatioGranularity[];
  /** The expression over its inputs, as text ("gross_profit / revenue"). */
  formula: string;
  inputs: string[];
  display_order: number;
  description: string;
}

/** One input row a ratio read, with the document it was read from. */
export interface RatioInputRow {
  input: string;
  label: string;
  /**
   * Absent from an API before it was served. `percent` is in percent points
   * (12.5 is 12.5%): the consensus' expected EPS growth, which PEG divides by.
   */
  unit?: "currency" | "per_share" | "shares" | "count" | "percent";
  granularity: RatioGranularity;
  fiscal_year: number;
  /** 0 for a year. */
  fiscal_quarter: number;
  period_end: string | null;
  value: number;
  currency: string | null;
  /** `statement`, `kpi`, `calculated`, `price`... */
  source: string;
  source_url: string | null;
  /** The cell or the arithmetic it was read from. */
  source_quote: string | null;
  /** `source_url` with a text fragment that scrolls to the quote. */
  source_link: string | null;
  approximate: boolean;
}

export interface RatioValue {
  fiscal_year: number;
  /** 0 for a year. */
  fiscal_quarter: number;
  period_end: string | null;
  /** On the basis asked. */
  value: number;
  /** As first printed; null where the period was first printed as a reprint. */
  original_value: number | null;
  /** Of an amount (free cash flow, market cap, a per-share figure). */
  currency: string | null;
  /**
   * An input it reads stands in for a figure the company does not print
   * (shares outstanding from the weighted average count, Walmart's
   * intangible assets from its indefinite-lived alone).
   */
  approximate: boolean;
  /** With `components`: the two figures it divides, and every input row. */
  numerator?: number | null;
  denominator?: number | null;
  inputs?: RatioInputRow[];
}

export interface RatioSeries {
  ratio: string;
  label: string;
  category: RatioCategory;
  unit: RatioUnit;
  granularity: RatioGranularity;
  basis: RatioBasis;
  values: RatioValue[];
}

/** `restated`: as the statement tables show it. `original`: as first printed. */
export type RatioBasis = "restated" | "original";

/**
 * A daily ratio's basis. `as_known`: each day reads what was published by
 * then, a restatement from the day it was filed. `restated`: every period
 * as the statements show it now, as most providers' charts do.
 */
export type DailyBasis = "as_known" | "restated";

export interface RatioStats {
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  /** The first and third quartiles; absent from an API before they were served. */
  p25?: number | null;
  p75?: number | null;
  /** The share of the window's days, in percent, it was no higher than its last value. */
  percentile: number | null;
}

/** A day inside the window on which the figures a ratio divides by changed. */
export interface RatioBase {
  effective_date: string;
  fiscal_year: number;
  fiscal_quarter: number;
  /** A ratio asked for reads a figure of this base from a stand-in. */
  approximate: boolean;
  /**
   * Each ratio asked for that does, with those figures in words ("tangible
   * book equity"); absent from an API before it was served.
   */
  approximate_ratios?: Record<string, string[]>;
}

/**
 * A run of sampled days on which a ratio has no value, and why.
 * `not_positive`: a figure it needs above zero is at or below it (a trailing
 * loss under a P/E), so the ratio means nothing there; `figures` names it.
 * `no_figure`: nothing to divide (no results yet, no consensus seen within
 * 120 days, a figure the base lacks).
 */
export interface RatioGap {
  start: string;
  end: string;
  reason: "not_positive" | "no_figure";
  figures?: string | null;
}

/** A sampled day: its last trading day, and each ratio asked (null: none that day). */
export interface DailyRatioRow {
  date: string;
  values: Record<string, number | null>;
}

export interface DailyRatios {
  ticker: string;
  requested: string;
  company_id: number;
  /** The company's reporting currency, which each close is converted into. */
  currency: string | null;
  basis: DailyBasis;
  range: PriceRange | null;
  start: string;
  end: string;
  interval: PriceInterval;
  ratios: string[];
  rows: DailyRatioRow[];
  bases: RatioBase[];
  stats: Record<string, RatioStats> | null;
  /** Each ratio's runs with no value; absent from an API before they were served. */
  gaps?: Record<string, RatioGap[]>;
}

export interface LatestPeriodRatio {
  fiscal_year: number;
  fiscal_quarter: number;
  period_end: string | null;
  value: number;
  currency: string | null;
  approximate: boolean;
}

export interface LatestRatios {
  ticker: string;
  requested: string;
  company_id: number;
  currency: string | null;
  basis: DailyBasis;
  /** The listing's last bar. */
  date: string;
  /** The period whose figures the market ratios divide by that day. */
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  /** A market ratio given reads a figure of the base from a stand-in. */
  approximate: boolean;
  /** Each that does, with those figures in words, as `RatioBase` gives them. */
  approximate_ratios?: Record<string, string[]>;
  market: Record<string, number | null>;
  /** Each trailing-twelve-month ratio at its latest period with a value. */
  ttm: Record<string, LatestPeriodRatio>;
}

export interface PeriodQuery {
  ticker: string;
  granularity: RatioGranularity;
  /** Every ratio of the granularity when left out. */
  ratios?: string[];
  basis?: RatioBasis;
  components?: boolean;
  fromFiscalYear?: number;
  toFiscalYear?: number;
}

export interface DailyQuery {
  ticker: string;
  ratios: string[];
  /** Ignored when `start` or `end` is set. */
  range?: PriceRange;
  start?: string;
  end?: string;
  interval?: PriceInterval | "auto";
  maxPoints?: number;
  basis?: DailyBasis;
  stats?: boolean;
}

/** An error the API explains (an unknown ticker, no prices) keeps its reason. */
export class RatiosError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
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
    throw new RatiosError(`Failed to load ${what}: ${detail}`, response.status);
  }
  return (await response.json()) as T;
}

export class RatiosService {
  /** Every ratio the API computes, with its formula and spans. */
  static async getCatalog(): Promise<RatioDefinition[]> {
    return getJson<RatioDefinition[]>(
      new URL(`${API_BASE_URL}/ratios/catalog`),
      "the ratio catalog"
    );
  }

  /** Period ratios: one series per ratio the company has a value of. */
  static async getPeriods(query: PeriodQuery): Promise<RatioSeries[]> {
    const url = new URL(`${API_BASE_URL}/ratios/periods`);
    url.searchParams.set("ticker", query.ticker);
    url.searchParams.set("granularity", query.granularity);
    if (query.ratios?.length) {
      url.searchParams.set("ratios", query.ratios.join(","));
    }
    if (query.basis) url.searchParams.set("basis", query.basis);
    if (query.components) url.searchParams.set("components", "true");
    if (query.fromFiscalYear !== undefined) {
      url.searchParams.set("fiscal_year_start", String(query.fromFiscalYear));
    }
    if (query.toFiscalYear !== undefined) {
      url.searchParams.set("fiscal_year_end", String(query.toFiscalYear));
    }
    return getJson<RatioSeries[]>(url, "ratios");
  }

  /** Market ratios on every trading day, rolled up as `/prices` rolls up bars. */
  static async getDaily(query: DailyQuery): Promise<DailyRatios> {
    const url = new URL(`${API_BASE_URL}/ratios/`);
    url.searchParams.set("ticker", query.ticker);
    url.searchParams.set("ratios", query.ratios.join(","));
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
    if (query.basis) url.searchParams.set("basis", query.basis);
    if (query.stats) url.searchParams.set("stats", "true");
    const raw = await getJson<
      Omit<DailyRatios, "rows" | "ratios"> & {
        columns: string[];
        rows: Array<Array<string | number | null>>;
      }
    >(url, "daily ratios");
    const { columns, rows, ...rest } = raw;
    const ratios = columns.filter(c => c !== "date");
    const at = columns.indexOf("date");
    return {
      ...rest,
      ratios,
      rows: rows.map(row => ({
        date: String(row[at]),
        values: Object.fromEntries(
          ratios.map(key => {
            const value = row[columns.indexOf(key)];
            return [key, value === null ? null : Number(value)];
          })
        ),
      })),
    };
  }

  /** Each ticker's market ratios on its last bar and its latest TTM ratios. */
  static async getLatest(
    tickers: string[],
    basis?: DailyBasis
  ): Promise<LatestRatios[]> {
    const url = new URL(`${API_BASE_URL}/ratios/latest`);
    url.searchParams.set("tickers", tickers.join(","));
    if (basis) url.searchParams.set("basis", basis);
    return getJson<LatestRatios[]>(url, "the latest ratios");
  }
}
