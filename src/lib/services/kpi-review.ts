import { API_BASE_URL } from "@/lib/services/api-base";
import type { KpiSection } from "@/lib/services/kpis";

export type ReviewStatus = "proposed" | "accepted" | "rejected";

/** A figure the model read from prose, waiting for a reader's decision. */
export interface ReviewFact {
  id: number;
  /** What makes the fact the same fact across runs; an issue's source_ref. */
  fact_key: string;
  kpi: string;
  axis: string;
  member: string;
  label: string | null;
  unit: string | null;
  category: string | null;
  aggregation: "flow" | "stock" | "rate" | "average" | null;
  /** The KPI page's section and place in it, as the KPI series give them. */
  group?: KpiSection | null;
  display_order?: number | null;
  /** `actual` for a result, `guidance` for a forecast. */
  kind: "actual" | "guidance";
  fiscal_year: number;
  fiscal_quarter: number | null;
  /** 6 for a half year; null for a quarter or a year. */
  period_months: number | null;
  value: number | null;
  low: number | null;
  high: number | null;
  issued_date: string;
  document_type: string | null;
  source_url: string;
  source_link: string;
  quote: string;
  status: ReviewStatus;
  /** `reader` or the rule that decided; null while proposed. */
  decided_by?: string | null;
  reason?: string | null;
  decided_at?: string | null;
  method: string | null;
}

/** What a data issue is about; one report format serves every area. */
export type IssueArea = "statement" | "segment" | "kpi" | "other";

export type IssueType = "bad_value" | "gap" | "missing" | "redundant" | "other";

export type IssueStatus = "open" | "resolved" | "dismissed";

export interface IssueReport {
  area: IssueArea;
  issue_type: IssueType;
  /** The statement of a line or member; blank for a KPI. */
  statement?: string;
  /** A line's normalized label or a KPI's key; blank for a missing one. */
  metric?: string;
  axis?: string;
  member?: string;
  /** A KPI's result or its guidance; null for a statement line. */
  kind?: "actual" | "guidance" | null;
  granularity?: "quarterly" | "yearly" | null;
  fiscal_year?: number | null;
  fiscal_quarter?: number | null;
  period_end?: string | null;
  /** The value shown, and the right one when the reporter knows it. */
  value?: number | null;
  expected_value?: number | null;
  /** Where the value shown was read, the text shown with it, and a locator
   * in the source's own terms (a prose fact's fact_key). */
  source_kind?: "xbrl" | "table" | "prose" | "calculated" | null;
  source_url?: string;
  source_quote?: string;
  source_ref?: string;
  note?: string;
  /** `reader`, `agent`, or the diagnostic that found it. */
  detected_by?: string;
}

export interface DataIssue extends Required<IssueReport> {
  id: number;
  company_id: number;
  status: IssueStatus;
  cause: string | null;
  resolution: string;
  fix_ref: string;
  created_at: string;
  resolved_at: string | null;
}

/** How each kind of issue is named on the KPI page. */
export const KPI_ISSUE_TYPES: Array<{ value: IssueType; label: string }> = [
  { value: "bad_value", label: "Bad value" },
  { value: "gap", label: "Gap in the data" },
  { value: "missing", label: "Missing KPI" },
  { value: "redundant", label: "Redundant KPI" },
  { value: "other", label: "Other" },
];

/** Why a fact is rejected, in the names the extraction evaluation uses. */
export const REJECT_REASONS: Array<{ value: string; label: string }> = [
  { value: "part", label: "A part (a segment's figure)" },
  { value: "member", label: "Another member's figure (a reused name)" },
  { value: "other basis", label: "The other basis (GAAP / non-GAAP)" },
  { value: "period", label: "Wrong period" },
  { value: "second value", label: "A second value in the sentence" },
  { value: "another kpi", label: "Another KPI" },
  { value: "kind", label: "Result vs guidance" },
  { value: "sign", label: "Wrong sign" },
  { value: "not a fact", label: "Not a fact" },
];

const BASE = `${API_BASE_URL}/admin/kpi-review`;
const ISSUES = `${API_BASE_URL}/admin/issues`;

async function request<T>(
  base: string,
  path: string,
  ticker: string,
  init?: { method: "POST"; body: unknown },
  params: Record<string, string> = {}
): Promise<T> {
  const url = new URL(`${base}${path}`);
  url.searchParams.set("ticker", ticker);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url.toString(), {
    method: init?.method ?? "GET",
    headers: init ? { "Content-Type": "application/json" } : undefined,
    body: init ? JSON.stringify(init.body) : undefined,
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      // The status text is all there is.
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

export class KpiReviewService {
  /** The company's facts awaiting a decision (or of another status). */
  static listFacts(
    ticker: string,
    status: ReviewStatus | "all" = "proposed"
  ): Promise<ReviewFact[]> {
    return request<ReviewFact[]>(BASE, "/", ticker, undefined, { status });
  }

  /** Accept, reject or reopen facts; written to the database and the CSV. */
  static decide(
    ticker: string,
    ids: number[],
    status: ReviewStatus,
    reason = ""
  ): Promise<{ updated: number }> {
    return request(BASE, "/decide", ticker, {
      method: "POST",
      body: { ids, status, reason },
    });
  }

  /** Rebuild the company's KPI tables, so accepted facts show. */
  static apply(ticker: string): Promise<{ rows: Record<string, number> }> {
    return request(BASE, "/apply", ticker, { method: "POST", body: {} });
  }
}

/** Data issues of any area: statements, segments, KPIs. */
export class IssuesService {
  static list(
    ticker: string,
    filters: { status?: IssueStatus; area?: IssueArea } = {}
  ): Promise<DataIssue[]> {
    const params: Record<string, string> = {};
    if (filters.status) params.status = filters.status;
    if (filters.area) params.area = filters.area;
    return request<DataIssue[]>(ISSUES, "/", ticker, undefined, params);
  }

  static report(ticker: string, report: IssueReport): Promise<DataIssue> {
    return request(ISSUES, "/", ticker, { method: "POST", body: report });
  }

  static setStatus(
    ticker: string,
    id: number,
    status: IssueStatus,
    resolution = ""
  ): Promise<DataIssue> {
    return request(ISSUES, `/${id}/status`, ticker, {
      method: "POST",
      body: { status, resolution },
    });
  }
}
