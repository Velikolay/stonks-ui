import { API_BASE_URL } from "@/lib/services/api-base";

export type Granularity = "quarterly" | "yearly";

/**
 * What the API holds. `half_yearly` is for KPIs a company publishes twice a
 * year (Netflix's hours viewed); the page draws them in its quarterly view.
 */
export type ApiGranularity = Granularity | "half_yearly";

/** How a KPI adds up over time, which decides how it is drawn. */
export type Aggregation = "flow" | "stock" | "rate" | "average";

export interface KpiValue {
  value: number;
  period_end: string | null;
  fiscal_year: number;
  fiscal_quarter: number | null;
  /** 1 or 2 on a half-yearly value: the first or second half of the year. */
  fiscal_half?: number | null;
  /**
   * Where it was read: `statement` (the 10-Q or 10-K's statement tables),
   * `company_facts` (a fact a filing tagged), `table` (a document's table)
   * or `extracted` (prose). A calculated value's is that of the figure it
   * starts from.
   */
  source: "statement" | "company_facts" | "table" | "extracted";
  /** `reported` as printed, or `calculated` from other figures. */
  source_type: string;
  /** The layer a data issue names: `xbrl`, `table`, `prose` or `calculated`. */
  source_kind: "xbrl" | "table" | "prose" | "calculated";
  source_url: string;
  /** The text that prints the value, or the arithmetic for a calculated one. */
  source_quote: string;
  /** `source_url` with a text fragment that scrolls to the quoted row. */
  source_link: string;
}

/** The page section a KPI is in: the GAAP results, else its category. */
export type KpiSection =
  | "gaap_results"
  | "operating"
  | "engagement"
  | "retention"
  | "non_gaap";

export interface KpiSeries {
  kpi: string;
  label: string;
  category: "operating" | "engagement" | "retention" | "non_gaap" | "anchor";
  unit: string;
  aggregation: Aggregation | null;
  group: KpiSection;
  /** Its place in its section; null orders by recency. */
  display_order: number | null;
  axis: string;
  member: string;
  values: KpiValue[];
}

export interface GuidanceIssue {
  kpi: string;
  label: string;
  unit: string;
  axis: string;
  member: string;
  fiscal_year: number;
  fiscal_quarter: number | null;
  issued_date: string;
  low: number | null;
  high: number | null;
  point: number | null;
  actual: number | null;
  /** The last issue before the result came out. */
  is_latest: boolean;
  /** `table` for a forecast column, `extracted` for a figure read from prose. */
  source?: string | null;
  source_url: string;
  source_quote: string;
  source_link: string;
  category?: KpiSeries["category"] | null;
  aggregation?: Aggregation | null;
  group?: KpiSection | null;
  display_order?: number | null;
}

/** A stock split: per-share figures before it stay as first printed. */
export interface StockSplit {
  effective_date: string;
  /** `new_shares` for `old_shares`: 7 for 1, or 1 for 10 in a reverse split. */
  new_shares: number;
  old_shares: number;
  /** The fiscal period it falls in, from the company's own filings. */
  fiscal_year: number | null;
  fiscal_quarter: number | null;
  source_url: string;
  source_quote: string;
  source_link: string;
}

async function getJson<T>(url: URL, what: string): Promise<T> {
  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error(`Failed to load ${what}: ${response.statusText}`);
  }
  return (await response.json()) as T;
}

export class KpisService {
  /** Every KPI series of a company: one per KPI and cut. */
  static async getKpis(
    ticker: string,
    granularity: ApiGranularity
  ): Promise<KpiSeries[]> {
    const url = new URL(`${API_BASE_URL}/kpis/`);
    url.searchParams.set("ticker", ticker);
    url.searchParams.set("granularity", granularity);
    return getJson<KpiSeries[]>(url, "KPIs");
  }

  /** The company's stock splits, to mark on per-share charts. */
  static async getSplits(ticker: string): Promise<StockSplit[]> {
    const url = new URL(`${API_BASE_URL}/kpis/splits`);
    url.searchParams.set("ticker", ticker);
    return getJson<StockSplit[]>(url, "stock splits");
  }

  /** Every guidance issue of a company, with the result it guided. */
  static async getGuidance(ticker: string): Promise<GuidanceIssue[]> {
    const url = new URL(`${API_BASE_URL}/kpis/guidance`);
    url.searchParams.set("ticker", ticker);
    return getJson<GuidanceIssue[]>(url, "guidance");
  }
}
