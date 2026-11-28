import type {
  Aggregation,
  Granularity,
  KpiSeries,
  KpiValue,
} from "@/lib/services/kpis";

/** A fiscal period on the x-axis. */
export interface Period {
  /** Sorts chronologically: fiscal year × 4 + quarter, or the fiscal year. */
  order: number;
  label: string;
  fiscalYear: number;
}

/** One line or bar series of a view, with its values by period order. */
export interface ViewSeries {
  name: string;
  /** Position in the view's fixed member order: the series' color slot. */
  slot: number;
  values: Map<number, KpiValue>;
}

/** A way to look at a KPI: its total, or its members on one axis. */
export interface KpiView {
  id: string;
  name: string;
  series: ViewSeries[];
}

export interface KpiGroup {
  kpi: string;
  label: string;
  category: KpiSeries["category"];
  unit: string;
  aggregation: Aggregation | null;
  /** True when the company publishes it twice a year, not every quarter. */
  halfYearly: boolean;
  views: KpiView[];
}

/** How a view is drawn. */
export type ChartForm = "bars" | "line" | "stacked" | "lines";

/** What a cut is called on its switch; the axis names are the pipeline's. */
const AXIS_NAMES: Record<string, string> = {
  Geographical: "By region",
  Product: "By product",
  "Business Segment": "By segment",
};

/** The categorical palette holds eight hues; a ninth is never generated. */
export const MAX_SERIES = 8;

export function periodOf(value: KpiValue, granularity: Granularity): Period {
  if (granularity === "quarterly" && value.fiscal_half) {
    // A half closes the second or the fourth quarter, so it sits there on
    // the quarterly timeline and a year earlier is four steps back.
    return {
      order: value.fiscal_year * 4 + value.fiscal_half * 2 - 1,
      label: `H${value.fiscal_half} ${value.fiscal_year}`,
      fiscalYear: value.fiscal_year,
    };
  }
  if (granularity === "quarterly" && value.fiscal_quarter) {
    return {
      order: value.fiscal_year * 4 + value.fiscal_quarter - 1,
      label: `Q${value.fiscal_quarter} ${value.fiscal_year}`,
      fiscalYear: value.fiscal_year,
    };
  }
  return {
    order: value.fiscal_year,
    label: `FY${value.fiscal_year}`,
    fiscalYear: value.fiscal_year,
  };
}

function viewSeries(
  series: KpiSeries,
  name: string,
  slot: number,
  granularity: Granularity
): ViewSeries {
  const values = new Map<number, KpiValue>();
  for (const value of series.values) {
    values.set(periodOf(value, granularity).order, value);
  }
  return { name, slot, values };
}

/**
 * One group per KPI: its total first, then one view per axis it is cut on.
 * Members are ordered by name, so a member keeps its color whatever the
 * range shown and whichever members report in it.
 */
export function groupKpis(
  all: KpiSeries[],
  granularity: Granularity
): KpiGroup[] {
  const byKpi = new Map<string, KpiSeries[]>();
  for (const series of all) {
    if (!series.values.length) continue;
    byKpi.set(series.kpi, [...(byKpi.get(series.kpi) ?? []), series]);
  }
  const groups: KpiGroup[] = [];
  for (const [kpi, list] of byKpi) {
    const first = list[0];
    const views: KpiView[] = [];
    const total = list.find(s => s.axis === "");
    if (total) {
      views.push({
        id: "total",
        name: "Total",
        series: [viewSeries(total, first.label, 0, granularity)],
      });
    }
    const axes = [...new Set(list.map(s => s.axis).filter(Boolean))].sort();
    for (const axis of axes) {
      const members = list
        .filter(s => s.axis === axis)
        .sort((a, b) => a.member.localeCompare(b.member))
        .slice(0, MAX_SERIES);
      views.push({
        id: axis,
        name: AXIS_NAMES[axis] ?? `By ${axis.toLowerCase()}`,
        series: members.map((s, slot) =>
          viewSeries(s, s.member, slot, granularity)
        ),
      });
    }
    groups.push({
      kpi,
      label: first.label,
      category: first.category,
      unit: first.unit,
      aggregation: first.aggregation,
      halfYearly: list.every(s => s.values.every(v => !!v.fiscal_half)),
      views,
    });
  }
  return groups.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * A flow is a bar per period and a balance, rate or average is a line. Cut
 * by members, amounts that add up stack; rates and averages do not add up,
 * so each member is its own line.
 */
export function chartForm(
  aggregation: Aggregation | null,
  view: KpiView
): ChartForm {
  const additive = aggregation === "flow" || aggregation === "stock";
  if (view.series.length > 1) return additive ? "stacked" : "lines";
  return aggregation === "flow" ? "bars" : "line";
}

/** The periods any series of the view reports, oldest first. */
export function periodsOf(
  view: KpiView,
  granularity: Granularity,
  fromFiscalYear: number | null
): Period[] {
  const periods = new Map<number, Period>();
  for (const series of view.series) {
    for (const value of series.values.values()) {
      const period = periodOf(value, granularity);
      if (fromFiscalYear !== null && period.fiscalYear < fromFiscalYear) {
        continue;
      }
      periods.set(period.order, period);
    }
  }
  return [...periods.values()].sort((a, b) => a.order - b.order);
}

/** The same period a year earlier. */
export function yearEarlier(period: Period, granularity: Granularity): number {
  return period.order - (granularity === "quarterly" ? 4 : 1);
}

export function latestFiscalYear(all: KpiSeries[]): number | null {
  let latest: number | null = null;
  for (const series of all) {
    for (const value of series.values) {
      if (latest === null || value.fiscal_year > latest) {
        latest = value.fiscal_year;
      }
    }
  }
  return latest;
}
