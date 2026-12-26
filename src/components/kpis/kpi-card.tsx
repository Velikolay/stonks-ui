"use client";

import { type FiscalCalendar, periodLabel } from "@/lib/fiscal-period";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Flag } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatChange, formatKpi } from "@/lib/format-kpi";
import type { Granularity } from "@/lib/services/kpis";
import type { StockSplit } from "@/lib/services/splits";
import {
  formatPoint,
  type GapMark,
  KpiChart,
  layerColor,
  type SplitMark,
} from "./kpi-chart";
import {
  chartForm,
  halfFits,
  isGuidanceLayer,
  KpiGroup,
  KpiView,
  lastResultOrder,
  Layer,
  LAYER_NAMES,
  layersOf,
  type Period,
  periodsAfter,
  periodsOf,
  PointValue,
  ViewSeries,
  yearEarlier,
} from "./kpi-model";
import { type ChartTheme, useChartTheme } from "./kpi-theme";
import type { PeriodPriceLine } from "@/components/prices/price-model";
import type { ReviewFact } from "@/lib/services/kpi-review";
import { factPeriod, type Placement } from "./review/review-format";
import { KpiReviewPanel, Selection } from "./review/kpi-review-panel";
import type { KpiReview } from "./review/use-kpi-review";

interface KpiCardProps {
  /** The KPI on the timeline its card is drawn on. */
  group: KpiGroup;
  /**
   * The same KPI on the other timeline. Its guidance and proposals are drawn
   * on that timeline's view only; the card points there.
   */
  other?: KpiGroup | null;
  /** Periods before this fiscal year are left out; null shows them all. */
  fromFiscalYear: number | null;
  /**
   * The company's latest result on each timeline, by period order: a chart
   * that stops before it runs on to it, the periods after marked as a gap.
   */
  latestByTimeline?: Record<Granularity, number | null>;
  /** The company's fiscal calendar, for the end month of a period no result gives. */
  calendar?: FiscalCalendar | null;
  /** The company's stock splits, marked on a per-share KPI's chart. */
  splits?: StockSplit[];
  /** The share price per period, drawn beside the KPI; null when off. */
  price?: PeriodPriceLine | null;
  /** The axis to open on where the KPI is cut by it, as `?cut=` asks. */
  initialCut?: string | null;
  /** Review mode: the KPI's proposals and issues; null when it is off. */
  review?: KpiReview | null;
  /** The page's switches, offered for a fact this view does not draw. */
  onGranularityChange?: (granularity: Granularity) => void;
  onShowAllHistory?: () => void;
}

const SECONDARY = "text-slate-600 dark:text-slate-400";

type Shown = "both" | "results" | "guidance";

/**
 * A view's periods in the range, run on to the company's latest result when
 * the view's results stop before it; the periods after the last result are
 * the gap the chart marks.
 */
function withGap(
  periods: Period[],
  view: KpiView,
  layers: Layer[],
  granularity: Granularity,
  halfYearly: boolean,
  fromFiscalYear: number | null,
  latest: number | null,
  calendar: FiscalCalendar | null
): { periods: Period[]; gap: GapMark | null } {
  const last = lastResultOrder(view);
  if (
    !layers.includes("result") ||
    last === null ||
    latest === null ||
    last >= latest
  ) {
    return { periods, gap: null };
  }
  // A KPI that changed cadence steps as its last result does: Netflix's
  // hours viewed are quarters to 2015 and halves since, so after H1 the
  // next period due is H2, not Q3.
  const byHalves =
    halfYearly ||
    view.series.some(s => Boolean(s.layers.result.get(last)?.fiscal_half));
  const lastName =
    periods.find(p => p.order === last)?.label ??
    periodsAfter(last - 1, last, granularity, byHalves, calendar)[0]?.label ??
    "";
  const first =
    fromFiscalYear === null
      ? last
      : Math.max(
          last,
          (granularity === "yearly" ? fromFiscalYear : fromFiscalYear * 4) - 1
        );
  const have = new Set(periods.map(p => p.order));
  const after = periodsAfter(first, latest, granularity, byHalves, calendar);
  const all = [...periods, ...after.filter(p => !have.has(p.order))].sort(
    (a, b) => a.order - b.order
  );
  // A half-yearly KPI's quarters in between are not periods it owes.
  const inGap = all.filter(
    p =>
      p.order > last &&
      p.order <= latest &&
      (!byHalves || granularity === "yearly" || (p.order % 4) % 2 === 1)
  );
  if (!inGap.length) return { periods, gap: null };
  return {
    periods: all,
    gap: {
      from: inGap[0].label,
      to: inGap[inGap.length - 1].label,
      label: "Not reported",
      periods: inGap.length,
      last: lastName,
      latest: inGap[inGap.length - 1].label,
    },
  };
}

/** How a result compares with what was guided. */
function versusGuided(value: PointValue, unit: string): string | null {
  const actual = value.actual;
  if (actual === null || actual === undefined) return null;
  const { low, high } = value;
  if (
    low !== null &&
    low !== undefined &&
    high !== null &&
    high !== undefined &&
    low !== high
  ) {
    if (actual > high) {
      const over = formatChange(actual, high, unit);
      return over ? `${over} above the range` : "above the range";
    }
    if (actual < low) {
      const under = formatChange(actual, low, unit);
      return under ? `${under} below the range` : "below the range";
    }
    return "within the range";
  }
  const change = formatChange(actual, value.value, unit);
  return change ? `${change} vs guided` : null;
}

/** The layers drawn, each with its key: a layer's hue, or a member's. */
function LayerLegend({
  layers,
  single,
  theme,
}: {
  layers: Layer[];
  single: boolean;
  theme: ChartTheme;
}) {
  return (
    <ul
      className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", SECONDARY)}
      aria-label="Layers"
    >
      {layers.map(layer => (
        <li key={layer} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-[2px]"
            style={{
              background: single
                ? layerColor(theme, layer, 0, true)
                : layer === "proposed_result" || layer === "proposed_guidance"
                  ? "repeating-linear-gradient(45deg, #888 0 2px, transparent 2px 4px)"
                  : "#888",
              opacity: !single && isGuidanceLayer(layer) ? 0.5 : 1,
            }}
            aria-hidden
          />
          {LAYER_NAMES[layer]}
        </li>
      ))}
    </ul>
  );
}

function SourceLink({ value }: { value: PointValue }) {
  return (
    <a
      href={value.source_link}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-sm font-medium text-slate-900 underline underline-offset-2 hover:no-underline dark:text-slate-100"
    >
      Open source
      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}

/** The value of one series at the selected period, with where it is printed. */
function SourceRow({
  series,
  value,
  layer,
  unit,
  color,
  showName,
  showLayer,
  issues = [],
  onReport,
}: {
  series: ViewSeries;
  value: PointValue;
  layer: Layer;
  unit: string;
  color: string;
  showName: boolean;
  showLayer: boolean;
  /** For guidance: every issue for the period, the drawn one among them. */
  issues?: PointValue[];
  /** Review mode: report an issue with this very value. */
  onReport?: () => void;
}) {
  const outcome = isGuidanceLayer(layer) ? versusGuided(value, unit) : null;
  const others = issues.filter(issue => issue !== value);
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {(showName || showLayer) && (
          <span className="inline-flex items-center gap-1.5 text-sm">
            <span
              className="inline-block h-2.5 w-2.5 rounded-[2px]"
              style={{ background: color }}
              aria-hidden
            />
            {[showName ? series.name : "", showLayer ? LAYER_NAMES[layer] : ""]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
        <span className="text-sm font-semibold tabular-nums">
          {formatPoint(value, unit)}
        </span>
        <span className={cn("text-xs", SECONDARY)}>
          {layer === "result"
            ? value.source_type
            : value.issued_date
              ? `issued ${value.issued_date}`
              : ""}
        </span>
        <SourceLink value={value} />
        {onReport && (
          <button
            type="button"
            onClick={onReport}
            aria-label={`Report an issue with ${LAYER_NAMES[layer].toLowerCase()} ${formatPoint(value, unit)}`}
            className={cn(
              "inline-flex items-center gap-1 text-xs underline underline-offset-2",
              SECONDARY
            )}
          >
            <Flag className="h-3 w-3" aria-hidden />
            Report
          </button>
        )}
      </div>
      <p
        className={cn(
          "break-words rounded bg-slate-50 px-2 py-1 font-mono text-xs dark:bg-slate-900",
          SECONDARY
        )}
      >
        {value.source_quote}
      </p>
      {outcome && value.actual !== null && value.actual !== undefined && (
        <p className={cn("text-xs", SECONDARY)}>
          Result {formatKpi(value.actual, unit)}, {outcome}
        </p>
      )}
      {others.length > 0 && (
        <div className="space-y-0.5">
          <p className={cn("text-xs", SECONDARY)}>
            {others.length === 1
              ? "Also issued for this period:"
              : `${others.length} other issues for this period:`}
          </p>
          <ul className="space-y-0.5 text-xs">
            {others.map((issue, index) => (
              <li
                // Two documents can issue one figure on one day.
                key={`${issue.issued_date}-${index}`}
                className="flex flex-wrap items-center gap-x-2"
              >
                <span className={cn("tabular-nums", SECONDARY)}>
                  {issue.issued_date}
                </span>
                <span className="font-medium tabular-nums">
                  {formatPoint(issue, unit)}
                </span>
                <a
                  href={issue.source_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={issue.source_quote}
                  className="inline-flex items-center gap-1 underline underline-offset-2 hover:no-underline"
                >
                  Open
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function KpiCard({
  group,
  other = null,
  fromFiscalYear,
  latestByTimeline,
  calendar = null,
  splits = [],
  price = null,
  initialCut,
  review,
  onGranularityChange,
  onShowAllHistory,
}: KpiCardProps) {
  const theme = useChartTheme();
  const granularity = group.granularity;
  // Open on the cut `?cut=` asks for, else on the first with results: a KPI
  // reported only by member may carry guidance on its total alone.
  const [viewId, setViewId] = useState(
    group.views.find(v => v.id === initialCut)?.id ??
      group.views.find(v => v.series.some(s => s.values.size > 0))?.id ??
      group.views[0]?.id ??
      "total"
  );
  const [selectedOrder, setSelectedOrder] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [shown, setShown] = useState<Shown>("both");
  // Review mode: the report dialog, and which source row it was opened from.
  const [reporting, setReporting] = useState(false);
  const [reportFrom, setReportFrom] = useState<number | null>(null);

  // Only cuts and layers with a period in the range shown are offered: one
  // with none would leave an empty chart, or no card at all.
  const inRange = (v: KpiView, only?: Layer[]): boolean =>
    periodsOf(v, granularity, fromFiscalYear, only).length > 0;
  const views = group.views.filter(v => inRange(v));
  const offered = views.length ? views : group.views;
  const view = offered.find(v => v.id === viewId) ?? offered[0];
  const form = chartForm(group.aggregation, view);
  // Results and guidance share a chart; where both exist either can be
  // shown alone. A cut shows one of them at a time, results unless the
  // reader picks guidance: each member's guidance beside every member's
  // results is too much for one chart. The total offers both together.
  const available = layersOf(view).filter(layer => inRange(view, [layer]));
  const both =
    available.some(isGuidanceLayer) && available.some(l => !isGuidanceLayer(l));
  const isCut = view.id !== "total";
  const options: Shown[] = isCut
    ? ["results", "guidance"]
    : ["both", "results", "guidance"];
  const showing: Shown = isCut && shown === "both" ? "results" : shown;
  const layers = available.filter(
    layer =>
      !both ||
      showing === "both" ||
      (showing === "guidance") === isGuidanceLayer(layer)
  );
  const latestHere = latestByTimeline?.[granularity] ?? null;
  // `layers` is rebuilt every render; its names are what matter.
  const layerKey = layers.join();
  const { periods, gap } = useMemo(
    () =>
      withGap(
        periodsOf(view, granularity, fromFiscalYear, layers, calendar),
        view,
        layers,
        granularity,
        group.halfYearly,
        fromFiscalYear,
        latestHere,
        calendar
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      view,
      granularity,
      fromFiscalYear,
      layerKey,
      calendar,
      group.halfYearly,
      latestHere,
    ]
  );

  // What the other timeline holds that this one cannot draw: full-year
  // guidance beside quarterly results, proposals for full years. A note
  // points there; the yearly view draws it.
  const otherHolds = other
    ? (["guidance", "proposed_guidance", "proposed_result"] as Layer[]).filter(
        layer =>
          other.views.some(
            v => periodsOf(v, other.granularity, fromFiscalYear, [layer]).length
          )
      )
    : [];

  // A per-share figure is kept as first printed, so a split shows as a step;
  // the chart marks where the share count changed.
  const splitMarks = useMemo<SplitMark[]>(
    () =>
      group.unit !== "usd_per_share"
        ? []
        : splits.flatMap(split =>
            split.fiscal_year === null
              ? []
              : [
                  {
                    order:
                      granularity === "yearly"
                        ? split.fiscal_year
                        : split.fiscal_year * 4 +
                          (split.fiscal_quarter ?? 4) -
                          1,
                    label: `${split.new_shares}:${split.old_shares} ${
                      split.new_shares > split.old_shares
                        ? "split"
                        : "reverse split"
                    }`,
                  },
                ]
          ),
    [group.unit, splits, granularity]
  );
  // The headline and the default selection are the latest result; guidance
  // runs past it into periods not yet reported.
  const total = group.views.find(v => v.id === "total")?.series[0];
  const resultOrders = periods
    .filter(p => view.series.some(s => s.values.has(p.order)))
    .map(p => p.order);
  const latestResult =
    periods.find(p => p.order === resultOrders[resultOrders.length - 1]) ??
    null;
  const latest = latestResult ?? periods[periods.length - 1] ?? null;

  // A period that left the range, or another granularity's, is not selected.
  useEffect(() => {
    if (
      selectedOrder !== null &&
      !periods.some(p => p.order === selectedOrder)
    ) {
      setSelectedOrder(null);
    }
  }, [periods, selectedOrder]);

  if (!latest) return null;
  const selected = periods.find(p => p.order === selectedOrder) ?? latest;

  // The headline is the KPI's total; a KPI reported only by member has none.
  const headline = total?.values.get(latest.order);
  const before = total?.values.get(yearEarlier(latest, granularity));
  const beforeLabel = periods.find(
    p => p.order === yearEarlier(latest, granularity)
  )?.label;
  // The table marks the first period on a split's new share count, as the
  // chart does.
  const splitAt = new Map<number, string>();
  for (const mark of splitMarks) {
    const first = periods.find(p => p.order >= mark.order);
    if (first && first !== periods[0]) splitAt.set(first.order, mark.label);
  }
  // A per-share figure on either side of a split is on another share count:
  // the change between them is the split, not the business, so none is shown.
  const acrossSplit = splitMarks.some(
    mark =>
      mark.order > yearEarlier(latest, granularity) &&
      mark.order <= latest.order
  );
  const change =
    headline && before && !acrossSplit
      ? formatChange(headline.value, before.value, group.unit)
      : null;

  // Only members with a figure in the periods shown are drawn, listed and
  // tabulated: a cut's members over its whole history can be many more than
  // its colors, and members a decade apart may share one.
  const drawn = view.series.filter(s =>
    layers.some(layer => periods.some(p => s.layers[layer].has(p.order)))
  );
  const single = drawn.length === 1;
  const columns = layers.flatMap(layer =>
    drawn.filter(s => s.layers[layer].size).map(s => ({ s, layer }))
  );
  const sources = layers.flatMap(layer =>
    drawn
      .filter(s => s.layers[layer].has(selected.order))
      .map(s => ({
        s,
        layer,
        value: s.layers[layer].get(selected.order) as PointValue,
      }))
  );
  // A report starts from the value flagged in the sources, else from the
  // first one shown for the selected period; it carries what the reader saw.
  const selectionOf = (entry?: (typeof sources)[number]): Selection => ({
    axis: view.id === "total" ? "" : view.id,
    member: view.id === "total" || !entry ? "" : entry.s.name,
    kind: entry && isGuidanceLayer(entry.layer) ? "guidance" : "actual",
    fiscal_year: selected.fiscalYear,
    // A half sits on its closing quarter, 2 or 4, as the pipeline stores it.
    fiscal_quarter:
      granularity === "quarterly"
        ? selected.order - selected.fiscalYear * 4 + 1
        : null,
    ...(entry
      ? {
          period_end: entry.value.period_end,
          value: entry.value.value,
          source_kind: entry.value.source_kind ?? null,
          source_url: entry.value.source_url,
          source_quote: entry.value.source_quote,
          source_ref: entry.value.fact_key ?? "",
        }
      : {}),
  });
  const selection = selectionOf(sources[reportFrom ?? 0] ?? undefined);

  /** The card's KPI on a fact's timeline. */
  const groupFor = (yearly: boolean): KpiGroup | null =>
    yearly === (granularity === "yearly") ? group : other;

  // Whether the KPI keeps an accepted value of the fact's kind for its cut
  // and period, once the fact is rejected: if not, the rejection leaves a
  // gap.
  const periodHasValue = (fact: ReviewFact): boolean => {
    const yearly = !fact.fiscal_quarter;
    const owner = groupFor(yearly);
    if (!owner) return false;
    const order = yearly
      ? fact.fiscal_year
      : fact.fiscal_year * 4 + (fact.fiscal_quarter as number) - 1;
    const cut = owner.views.find(v => v.id === (fact.axis || "total"));
    const series = fact.axis
      ? cut?.series.find(s => s.name === fact.member)
      : cut?.series[0];
    const layer = fact.kind === "guidance" ? "guidance" : "result";
    return Boolean(series?.layers[layer].has(order));
  };

  // Whether this view draws a fact, and if not why and what shows it: its
  // span (a year on the quarterly view), its cut, the results or guidance
  // filter, the history range, in the order a reader would switch them.
  const placement = (fact: ReviewFact): Placement => {
    if (fact.status === "rejected") {
      return { onChart: false, reason: "rejected, so not drawn" };
    }
    const yearly = !fact.fiscal_quarter || fact.period_months === 12;
    if (yearly !== (granularity === "yearly")) {
      const target: Granularity = yearly ? "yearly" : "quarterly";
      return {
        onChart: false,
        reason: yearly ? "a full year" : "a quarter",
        action: onGranularityChange
          ? {
              label: yearly ? "Show yearly" : "Show quarterly",
              run: () => onGranularityChange(target),
            }
          : undefined,
      };
    }
    const cut = fact.axis || "total";
    if (cut !== view.id) {
      const target = group.views.find(v => v.id === cut);
      return {
        onChart: false,
        reason: target ? target.name.toLowerCase() : `cut by ${fact.axis}`,
        action: target
          ? { label: `Show ${target.name}`, run: () => setViewId(target.id) }
          : undefined,
      };
    }
    if (
      fact.kind === "guidance" ? showing === "results" : showing === "guidance"
    ) {
      // A cut has no "both": it shows the fact's own kind instead.
      const next: Shown = !isCut
        ? "both"
        : fact.kind === "guidance"
          ? "guidance"
          : "results";
      return {
        onChart: false,
        reason: fact.kind === "guidance" ? "guidance hidden" : "results hidden",
        action: {
          label: next === "both" ? "Show both" : `Show ${next}`,
          run: () => setShown(next),
        },
      };
    }
    if (fromFiscalYear !== null && fact.fiscal_year < fromFiscalYear) {
      return {
        onChart: false,
        reason: `${factPeriod(fact)}, before the range shown`,
        action: onShowAllHistory
          ? { label: "Show all history", run: onShowAllHistory }
          : undefined,
      };
    }
    if (!halfFits(fact, group.quarterYears)) {
      return {
        onChart: false,
        reason: "a half year, and this KPI is drawn by quarter",
      };
    }
    // An accepted result loses to a value printed in a table for the period.
    if (fact.status === "accepted" && fact.kind === "actual") {
      const order = yearly
        ? fact.fiscal_year
        : fact.fiscal_year * 4 + (fact.fiscal_quarter as number) - 1;
      const series = fact.axis
        ? view.series.find(s => s.name === fact.member)
        : view.series[0];
      const drawn = series?.values.get(order);
      if (drawn && drawn.source_url !== fact.source_url) {
        return {
          onChart: false,
          reason: "a value printed in a table is drawn for this period",
        };
      }
    }
    return { onChart: true };
  };

  // Where the other timeline holds guidance or proposals, the card says so
  // and offers the switch: "Full-year guidance and proposals on the yearly
  // view".
  const otherNote = otherHolds.length
    ? `${other?.granularity === "yearly" ? "Full-year" : "Quarterly"} ${[
        otherHolds.includes("guidance") ? "guidance" : "",
        otherHolds.some(l => l !== "guidance") ? "proposals" : "",
      ]
        .filter(Boolean)
        .join(" and ")} on the ${other?.granularity} view`
    : null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle className="text-base font-medium">
              {group.label}
            </CardTitle>
            {group.halfYearly && (
              <p className={cn("mt-0.5 text-xs", SECONDARY)}>
                Published twice a year
              </p>
            )}
            {otherNote && other && (
              <p className={cn("mt-0.5 text-xs", SECONDARY)}>
                {otherNote}
                {onGranularityChange && (
                  <>
                    {" · "}
                    <button
                      type="button"
                      className="underline underline-offset-2"
                      onClick={() => onGranularityChange(other.granularity)}
                    >
                      Show {other.granularity}
                    </button>
                  </>
                )}
              </p>
            )}
            {headline && (
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
                <span className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {formatKpi(headline.value, group.unit)}
                </span>
                <span
                  className={cn("text-sm", SECONDARY)}
                  title={periodLabel(latest.label, latest.end)}
                >
                  {latest.label}
                  {change && beforeLabel
                    ? ` · ${change} vs ${beforeLabel}`
                    : ""}
                </span>
              </div>
            )}
            {gap && (
              <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">
                Not reported after {gap.last}; the company has reported through{" "}
                {gap.latest}
              </p>
            )}
          </div>
          {offered.length > 1 && (
            <div
              className="flex shrink-0 rounded-md border border-slate-200 p-0.5 dark:border-slate-700"
              role="group"
              aria-label={`${group.label} view`}
            >
              {offered.map(v => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setViewId(v.id)}
                  aria-pressed={v.id === view.id}
                  className={cn(
                    "rounded px-2 py-1 text-xs",
                    v.id === view.id
                      ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                      : SECONDARY
                  )}
                >
                  {v.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {both && (
          <div
            className="flex w-fit rounded-md border border-slate-200 p-0.5 dark:border-slate-700"
            role="group"
            aria-label={`${group.label} results or guidance`}
          >
            {options.map(option => (
              <button
                key={option}
                type="button"
                onClick={() => setShown(option)}
                aria-pressed={option === showing}
                className={cn(
                  "rounded px-2 py-0.5 text-xs",
                  option === showing
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : SECONDARY
                )}
              >
                {option === "both"
                  ? "Both"
                  : option === "results"
                    ? "Results"
                    : "Guidance"}
              </button>
            ))}
          </div>
        )}

        {(layers.length > 1 || layers.some(l => l !== "result")) && (
          <LayerLegend layers={layers} single={single} theme={theme} />
        )}

        {/* A split names its series even when it holds one. */}
        {(drawn.length > 1 || view.id !== "total") && (
          <ul
            className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", SECONDARY)}
          >
            {drawn.map(s => (
              <li key={s.name} className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-block",
                    form === "lines"
                      ? "h-0.5 w-3 rounded-full"
                      : "h-2.5 w-2.5 rounded-[2px]"
                  )}
                  style={{
                    background: layerColor(theme, "result", s.slot, single),
                  }}
                  aria-hidden
                />
                {s.name}
              </li>
            ))}
          </ul>
        )}

        {showTable ? (
          <div className="max-h-[220px] overflow-auto">
            <table className="w-full text-sm">
              <thead className={cn("text-left text-xs", SECONDARY)}>
                <tr>
                  <th className="py-1 pr-3 font-medium">Period</th>
                  {columns.map(({ s, layer }) => (
                    <th
                      key={`${s.name}-${layer}`}
                      className="py-1 pr-3 text-right font-medium"
                    >
                      {[
                        single && layers.length > 1 ? "" : s.name,
                        layers.length > 1 ? LAYER_NAMES[layer] : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...periods].reverse().map(period => (
                  <tr
                    key={period.order}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="py-1 pr-3">
                      <button
                        type="button"
                        className="underline-offset-2 hover:underline"
                        onClick={() => setSelectedOrder(period.order)}
                        title={periodLabel(period.label, period.end)}
                      >
                        {period.label}
                      </button>
                      {splitAt.get(period.order) && (
                        <span className={cn("ml-2 text-xs", SECONDARY)}>
                          {splitAt.get(period.order)}
                        </span>
                      )}
                    </td>
                    {columns.map(({ s, layer }) => {
                      const value = s.layers[layer].get(period.order);
                      return (
                        <td
                          key={`${s.name}-${layer}`}
                          className="py-1 pr-3 text-right"
                        >
                          {value ? formatPoint(value, group.unit) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <KpiChart
            form={form}
            periods={periods}
            series={drawn}
            layers={layers}
            unit={group.unit}
            theme={theme}
            selectedOrder={selected.order}
            onSelect={setSelectedOrder}
            splits={splitMarks}
            gap={gap}
            price={price}
          />
        )}
        {!showTable &&
          price &&
          periods.some(p => price.values.has(p.order)) && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gray line, right axis: the share price at each period&apos;s
              close, split-adjusted.
            </p>
          )}

        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Source for {selected.label}
            </h4>
            <button
              type="button"
              onClick={() => setShowTable(show => !show)}
              className={cn("text-xs underline underline-offset-2", SECONDARY)}
            >
              {showTable ? "Show chart" : "Show table"}
            </button>
          </div>
          {sources.length ? (
            sources.map(({ s, layer, value }, index) => (
              <SourceRow
                key={`${s.name}-${layer}`}
                series={s}
                value={value}
                layer={layer}
                unit={group.unit}
                color={layerColor(theme, layer, s.slot, single)}
                showName={!single}
                showLayer={layers.length > 1 || layer !== "result"}
                issues={
                  layer === "guidance"
                    ? s.issues.get(selected.order)
                    : undefined
                }
                onReport={
                  review
                    ? () => {
                        setReportFrom(index);
                        setReporting(true);
                      }
                    : undefined
                }
              />
            ))
          ) : (
            <p className={cn("text-sm", SECONDARY)}>
              {gap && selected.order > (lastResultOrder(view) ?? Infinity)
                ? `Not reported: the last figure is for ${gap.last}.`
                : "Nothing reported for this period."}
            </p>
          )}
        </div>

        {review && (
          <KpiReviewPanel
            review={review}
            kpi={group.kpi}
            label={group.label}
            unit={group.unit}
            selection={selection}
            reporting={reporting}
            periodHasValue={periodHasValue}
            placement={placement}
            onReportingChange={open => {
              if (open) setReportFrom(null);
              setReporting(open);
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
