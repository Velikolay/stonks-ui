import { formatKpi } from "@/lib/format-kpi";
import type { IssueReport, ReviewFact } from "@/lib/services/kpi-review";

/**
 * Where a fact stands in the chart it belongs to: drawn in the view shown,
 * or not, with why and, where a switch shows it, the switch.
 */
export type Placement =
  | { onChart: true }
  | {
      onChart: false;
      reason: string;
      action?: { label: string; run: () => void };
    };

/** The period a fact is for, labelled as the charts label theirs. */
export function factPeriod(fact: ReviewFact): string {
  if (fact.period_months === 6 && fact.fiscal_quarter) {
    return `H${fact.fiscal_quarter / 2} ${fact.fiscal_year}`;
  }
  if (fact.fiscal_quarter) {
    return `Q${fact.fiscal_quarter} ${fact.fiscal_year}`;
  }
  return `FY${fact.fiscal_year}`;
}

/** A point, or a range's two ends. */
export function factAmount(fact: ReviewFact, unit: string): string {
  if (fact.low !== null && fact.high !== null) {
    return `${formatKpi(fact.low, unit)} – ${formatKpi(fact.high, unit)}`;
  }
  const one = fact.value ?? fact.low ?? fact.high;
  return one === null ? "—" : formatKpi(one, unit);
}

/**
 * The issue a rejected fact starts from: the fact's KPI, cut, kind and
 * period, the figure it held and the sentence it was read from, with the
 * fact's key in ``source_ref`` so the issue leads back to it. A rejection
 * that leaves its period with no value starts as a gap, one that leaves
 * another value there as a bad value.
 */
export function issueFromFact(
  fact: ReviewFact,
  periodHasValue: boolean
): IssueReport {
  const value =
    fact.value ??
    (fact.low !== null && fact.high !== null
      ? (fact.low + fact.high) / 2
      : (fact.low ?? fact.high));
  return {
    area: "kpi",
    issue_type: periodHasValue ? "bad_value" : "gap",
    metric: fact.kpi,
    axis: fact.axis,
    member: fact.member,
    kind: fact.kind,
    granularity: fact.fiscal_quarter ? "quarterly" : "yearly",
    fiscal_year: fact.fiscal_year,
    fiscal_quarter: fact.fiscal_quarter,
    value,
    source_kind: "prose",
    source_url: fact.source_url,
    source_quote: fact.quote,
    source_ref: fact.fact_key,
  };
}
