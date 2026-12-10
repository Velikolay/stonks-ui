"use client";

import { type FiscalCalendar, periodLabel } from "@/lib/fiscal-period";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Flag } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatChange, formatKpi } from "@/lib/format-kpi";
import type { Granularity } from "@/lib/services/kpis";
import type { StockSplit } from "@/lib/services/splits";
import { formatPoint, KpiChart, layerColor, type SplitMark } from "./kpi-chart";
import {
  chartForm,
  halfFits,
  isGuidanceLayer,
  KpiGroup,
  Layer,
  LAYER_NAMES,
  layersOf,
  periodsOf,
  PointValue,
  ViewSeries,
  yearEarlier,
} from "./kpi-model";
import { useChartTheme } from "./kpi-theme";
import type { ReviewFact } from "@/lib/services/kpi-review";
import { factPeriod, type Placement } from "./review/review-format";
import { KpiReviewPanel, Selection } from "./review/kpi-review-panel";
import type { KpiReview } from "./review/use-kpi-review";

interface KpiCardProps {
  group: KpiGroup;
  granularity: Granularity;
  /** Periods before this fiscal year are left out; null shows them all. */
  fromFiscalYear: number | null;
  /** The company's fiscal calendar, for the end month of a period no result gives. */
  calendar?: FiscalCalendar | null;
  /** The company's stock splits, marked on a per-share KPI's chart. */
  splits?: StockSplit[];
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
  onReport,
}: {
  series: ViewSeries;
  value: PointValue;
  layer: Layer;
  unit: string;
  color: string;
  showName: boolean;
  showLayer: boolean;
  /** Review mode: report an issue with this very value. */
  onReport?: () => void;
}) {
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
    </div>
  );
}

export function KpiCard({
  group,
  granularity,
  fromFiscalYear,
  calendar = null,
  splits = [],
  initialCut,
  review,
  onGranularityChange,
  onShowAllHistory,
}: KpiCardProps) {
  const theme = useChartTheme();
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
  const inRange = (v: KpiGroup["views"][number], only?: Layer[]) =>
    periodsOf(v, granularity, fromFiscalYear, only).length > 0;
  const views = group.views.filter(v => inRange(v));
  const offered = views.length ? views : group.views;
  const view = offered.find(v => v.id === viewId) ?? offered[0];
  const form = chartForm(group.aggregation, view);
  // Results and guidance share a chart; where both exist either can be
  // shown alone.
  const available = layersOf(view).filter(layer => inRange(view, [layer]));
  const both =
    available.some(isGuidanceLayer) && available.some(l => !isGuidanceLayer(l));
  const layers = available.filter(
    layer =>
      !both ||
      shown === "both" ||
      (shown === "guidance") === isGuidanceLayer(layer)
  );
  const periods = useMemo(
    () => periodsOf(view, granularity, fromFiscalYear, layers, calendar),
    // `layers` is rebuilt every render; its names are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, granularity, fromFiscalYear, layers.join(), calendar]
  );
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

  const single = view.series.length === 1;
  const columns = layers.flatMap(layer =>
    view.series.filter(s => s.layers[layer].size).map(s => ({ s, layer }))
  );
  const sources = layers.flatMap(layer =>
    view.series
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

  // Whether the KPI keeps an accepted value of the fact's kind for its cut
  // and period, once the fact is rejected: if not, the rejection leaves a
  // gap. A period of another span than the card shows is not known here.
  const periodHasValue = (fact: ReviewFact): boolean => {
    const yearly = !fact.fiscal_quarter;
    if (yearly !== (granularity === "yearly")) return false;
    const order = yearly
      ? fact.fiscal_year
      : fact.fiscal_year * 4 + (fact.fiscal_quarter as number) - 1;
    const cut = group.views.find(v => v.id === (fact.axis || "total"));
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
      const other: Granularity = yearly ? "yearly" : "quarterly";
      return {
        onChart: false,
        reason: yearly ? "a full year" : "a quarter",
        action: onGranularityChange
          ? {
              label: yearly ? "Show yearly" : "Show quarterly",
              run: () => onGranularityChange(other),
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
    if (fact.kind === "guidance" ? shown === "results" : shown === "guidance") {
      return {
        onChart: false,
        reason: fact.kind === "guidance" ? "guidance hidden" : "results hidden",
        action: { label: "Show both", run: () => setShown("both") },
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
            {(["both", "results", "guidance"] as Shown[]).map(option => (
              <button
                key={option}
                type="button"
                onClick={() => setShown(option)}
                aria-pressed={option === shown}
                className={cn(
                  "rounded px-2 py-0.5 text-xs",
                  option === shown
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
                      : layer === "proposed_result" ||
                          layer === "proposed_guidance"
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
        )}

        {view.series.length > 1 && (
          <ul
            className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", SECONDARY)}
          >
            {view.series.map(s => (
              <li key={s.name} className="inline-flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-block",
                    form === "lines"
                      ? "h-0.5 w-3 rounded-full"
                      : "h-2.5 w-2.5 rounded-[2px]"
                  )}
                  style={{
                    background: theme.series[s.slot % theme.series.length],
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
            series={view.series}
            layers={layers}
            unit={group.unit}
            theme={theme}
            selectedOrder={selected.order}
            onSelect={setSelectedOrder}
            splits={splitMarks}
          />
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
              Nothing reported for this period.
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
