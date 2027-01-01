import { API_BASE_URL } from "@/lib/services/api-base";

/** The figures a consensus is given for. */
export type EstimateMetric = "eps" | "revenue" | "eps_growth_long_term";

/** A fiscal quarter, a fiscal year, or the years ahead (a growth rate). */
export type EstimatePeriod = "quarter" | "year" | "long_term";

/**
 * Where a snapshot came from: the provider's live response, its record of
 * an earlier day's mean (`trend`), the Internet Archive's copy of its page,
 * that copy's record of the mean 7 to 90 days before it (`archive_trend`),
 * another site's archived page where no copy of the provider's is known
 * (`other_site`, its site in `source`), or a public page an agent read
 * (`manual`).
 */
export type EstimateOrigin =
  | "provider"
  | "trend"
  | "history"
  | "archive"
  | "archive_trend"
  | "other_site"
  | "manual";

/** One period's consensus over a run of days on which it stood unchanged. */
export interface Estimate {
  metric: EstimateMetric;
  period: EstimatePeriod;
  /** None for a long-term rate. */
  fiscal_year: number | null;
  /** 1-4 for a quarter, 0 for a year; none for a long-term rate. */
  fiscal_quarter: number | null;
  /** The period's end by the company's calendar. */
  period_end: string | null;
  /** The provider's date for it, a month end. */
  provider_period_end: string | null;
  /** On today's share count where per share; a rate as a fraction (0.12). */
  mean: number;
  low: number | null;
  high: number | null;
  analysts: number | null;
  /** The provider's figure for the period a year before. */
  year_ago: number | null;
  currency: string | null;
  /** The first and last day the consensus stood at these figures. */
  as_of: string;
  seen_through: string;
  origin: EstimateOrigin;
  source: string;
  split_factor: number;
  /** The day the period's results came out, where they have. */
  reported_on: string | null;
  source_url?: string | null;
  quote?: string | null;
}

/** The consensus as known on a day. */
export interface Consensus {
  ticker: string;
  requested: string;
  company_id: number;
  as_of: string | null;
  next_earnings: string | null;
  /** Whether the next earnings date is the provider's own estimate. */
  next_earnings_estimated: boolean | null;
  estimates: Estimate[];
}

/** A quarter's final consensus beside the provider's actual. */
export interface Surprise {
  fiscal_year: number;
  fiscal_quarter: number;
  period_end: string | null;
  reported_on: string | null;
  metric: EstimateMetric;
  /** On today's share count. */
  estimate: number | null;
  actual: number | null;
  surprise: number | null;
  /** The surprise over the consensus, as a fraction (0.06). */
  surprise_pct: number | null;
  currency: string | null;
  origin: EstimateOrigin;
  source: string;
  split_factor: number;
  /** The company's own diluted EPS, as first printed, on today's count. */
  eps_diluted: number | null;
  non_gaap_eps_diluted: number | null;
  /** Which of the two the actual follows; none where neither is comparable. */
  basis: "gaap" | "adjusted" | "unknown" | null;
  as_of: string;
}

/** Every snapshot of one period's consensus, by day. */
export interface EstimateHistory {
  ticker: string;
  requested: string;
  company_id: number;
  metric: EstimateMetric;
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  period_end: string | null;
  reported_on: string | null;
  /** Oldest first; where two start on one day, the later one is in force. */
  snapshots: Estimate[];
  /** A quarter's final consensus and actual. */
  surprise: Surprise | null;
}

export interface HistoryQuery {
  ticker: string;
  metric: EstimateMetric;
  /** Both left out for a long-term rate. */
  fiscalYear?: number;
  fiscalQuarter?: number;
}

/** An error the API explains (an unknown ticker, no estimates) keeps its reason. */
export class EstimatesError extends Error {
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
    throw new EstimatesError(
      `Failed to load ${what}: ${detail}`,
      response.status
    );
  }
  return (await response.json()) as T;
}

export class EstimatesService {
  /** Each period not yet reported on the day, by default the last stored. */
  static async getConsensus(ticker: string, asOf?: string): Promise<Consensus> {
    const url = new URL(`${API_BASE_URL}/estimates/`);
    url.searchParams.set("ticker", ticker);
    if (asOf) url.searchParams.set("as_of", asOf);
    return getJson<Consensus>(url, "the consensus");
  }

  /** Every snapshot of one period, with a quarter's actual. */
  static async getHistory(query: HistoryQuery): Promise<EstimateHistory> {
    const url = new URL(`${API_BASE_URL}/estimates/history`);
    url.searchParams.set("ticker", query.ticker);
    url.searchParams.set("metric", query.metric);
    if (query.fiscalYear !== undefined) {
      url.searchParams.set("fiscal_year", String(query.fiscalYear));
    }
    if (query.fiscalQuarter !== undefined) {
      url.searchParams.set("fiscal_quarter", String(query.fiscalQuarter));
    }
    return getJson<EstimateHistory>(url, "the consensus history");
  }

  /** Every quarter's final consensus against its actual, oldest first. */
  static async getSurprises(ticker: string): Promise<Surprise[]> {
    const url = new URL(`${API_BASE_URL}/estimates/surprises`);
    url.searchParams.set("ticker", ticker);
    const body = await getJson<{ quarters: Surprise[] }>(
      url,
      "the earnings surprises"
    );
    return body.quarters;
  }
}
