"use client";

import { useMemo } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import {
  axisDateFormatter,
  axisLabelIndexes,
  barLabel,
  escapeHtml,
} from "@/components/prices/price-model";
import { fiscalLabel } from "@/lib/fiscal-period";
import type { DailyRatios, RatioUnit } from "@/lib/services/ratios";
import {
  type AxisBounds,
  axisBounds,
  approximateFigures,
  dailyPoints,
  formatRatio,
  gapOn,
  labelledPeaks,
  newPeriods,
  noValueText,
  notPositiveRuns,
  type OffScaleRun,
  offScaleRuns,
  offScaleSide,
  pinnedToEdge,
  referenceOf,
} from "./ratio-model";

interface ValuationChartProps {
  daily: DailyRatios;
  ratio: string;
  unit: RatioUnit;
  /** The ratio's label, named in the tooltip where a second line is drawn. */
  label: string;
  /** A second ratio of the same unit, drawn beside it (its forward twin). */
  compare?: { ratio: string; label: string } | null;
  theme: ChartTheme;
}

/** Past this many new periods in a window, their lines are clutter. */
const PERIOD_LINES_UP_TO = 24;

interface TooltipParam {
  dataIndex: number;
}

/** A shaded stretch's label shows where it spans this share of the days. */
const SHADE_LABEL_SHARE = 0.04;

/**
 * The days a line runs past the axis, held at the edge as a dashed line, its
 * furthest value marked beside the edge: the line itself leaves the chart.
 */
function edgeSeries(
  values: Array<number | null>,
  runs: OffScaleRun[],
  labelled: Set<number>,
  dates: string[],
  bounds: AxisBounds,
  color: string,
  labelColor: string,
  format: (value: number) => string
) {
  if (!runs.length) return [];
  return [
    {
      type: "line" as const,
      data: pinnedToEdge(values, bounds),
      connectNulls: false,
      showSymbol: false,
      silent: true,
      lineStyle: { width: 1.5, color, type: "dashed" as const },
      itemStyle: { color },
      emphasis: { disabled: true },
      markPoint: {
        silent: true,
        animation: false,
        data: runs.map(run => {
          const above = run.side === "above";
          return {
            coord: [dates[run.peakIndex], above ? bounds.max : bounds.min],
            symbol: "triangle",
            symbolSize: 8,
            symbolRotate: above ? 0 : 180,
            itemStyle: { color },
            label: {
              show: labelled.has(run.peakIndex),
              position: above ? ("bottom" as const) : ("top" as const),
              formatter: `${above ? "↑" : "↓"} ${format(run.peak)}`,
              color: labelColor,
              fontSize: 10,
            },
          };
        }),
      },
    },
  ];
}

/**
 * A market ratio on every trading day of the window, sampled as the price
 * chart samples its bars: the line, the window's median dashed with the band
 * of its middle half behind it, and a dotted line where a new fiscal
 * period's figures took effect, so a step in the ratio reads as results
 * rather than the market. Days on which the ratio means nothing (a P/E over
 * a trailing loss) are shaded, and days drawn past an axis cut at a spike
 * are held at the edge with their furthest value marked.
 */
export function ValuationChart({
  daily,
  ratio,
  unit,
  label,
  compare = null,
  theme,
}: ValuationChartProps) {
  const option = useMemo<EChartsOption>(() => {
    const points = dailyPoints(daily, ratio);
    const twin = compare ? dailyPoints(daily, compare.ratio) : null;
    const dates = points.map(p => p.date);
    const { currency } = daily;
    const color = theme.series[0];
    const reference = referenceOf(daily.stats?.[ratio]);
    const bounds = axisBounds(daily.stats?.[ratio]);
    const values = points.map(p => p.value);
    const twinValues = twin ? twin.map(p => p.value) : null;
    const offScale = offScaleRuns(values, bounds);
    const twinOffScale = twinValues ? offScaleRuns(twinValues, bounds) : [];
    const [peaks, twinPeaks] = labelledPeaks(
      [offScale, twinOffScale],
      dates.length
    );
    const format = (value: number) => formatRatio(value, unit, currency);
    const shaded = notPositiveRuns(daily, ratio, dates);
    const labelFrom = Math.max(3, Math.round(dates.length * SHADE_LABEL_SHARE));
    const dateLabel = axisDateFormatter(daily.start, daily.end);
    const labelled = axisLabelIndexes(dates, daily.start, daily.end);
    // Each new period on the first sampled day on or after it takes effect.
    const periods = newPeriods(daily);
    const periodLines =
      periods.length <= PERIOD_LINES_UP_TO
        ? periods.flatMap(p => {
            const at = dates.find(d => d >= p.date);
            return at
              ? [
                  {
                    xAxis: at,
                    label: { show: false },
                    lineStyle: {
                      color: theme.axis,
                      width: 1,
                      type: "dotted" as const,
                    },
                  },
                ]
              : [];
          })
        : [];
    const lines = [
      ...periodLines,
      ...(reference.median !== null
        ? [
            {
              yAxis: reference.median,
              label: {
                show: true,
                position: "insideEndTop" as const,
                formatter: `Median ${formatRatio(reference.median, unit, currency)}`,
                color: theme.textSecondary,
                fontSize: 10,
              },
              lineStyle: {
                color: theme.textSecondary,
                width: 1,
                type: "dashed" as const,
              },
            },
          ]
        : []),
    ];
    const band = reference.band
      ? [[{ yAxis: reference.band[0] }, { yAxis: reference.band[1] }]]
      : [];
    // The base in effect each sampled day: the latest that took effect by then.
    const bases = [...daily.bases].sort((a, b) =>
      a.effective_date < b.effective_date ? -1 : 1
    );
    const baseOn = (date: string) => {
      let found = null;
      for (const base of bases) {
        if (base.effective_date <= date) found = base;
        else break;
      }
      return found;
    };

    return {
      animation: false,
      grid: { left: 4, right: 16, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "category",
        data: dates,
        boundaryGap: false,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.axis } },
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          hideOverlap: true,
          ...(labelled
            ? { interval: (index: number) => labelled.has(index) }
            : {}),
          formatter: (value: string) => dateLabel(value),
        },
      },
      yAxis: {
        type: "value",
        scale: true,
        ...(bounds.max !== null ? { max: bounds.max } : {}),
        ...(bounds.min !== null ? { min: bounds.min } : {}),
        splitNumber: 4,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          formatter: (value: number) =>
            formatRatio(value, unit, currency, { axis: true }),
        },
        splitLine: { lineStyle: { color: theme.grid } },
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: theme.surface,
        borderColor: theme.grid,
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: theme.text, fontSize: 12 },
        axisPointer: {
          type: "line",
          lineStyle: { color: theme.axis, width: 1 },
        },
        formatter: (raw: unknown) => {
          const params = (Array.isArray(raw) ? raw : [raw]) as TooltipParam[];
          const point = points[params[0]?.dataIndex ?? -1];
          if (!point) return "";
          const muted = (text: string) =>
            `<span style="color:${theme.textSecondary}">${escapeHtml(text)}</span>`;
          const base = baseOn(point.date);
          const named = (name: string, text: string) =>
            twin ? `${escapeHtml(name)} ${text}` : text;
          // Past the axis the line has left the chart: say so beside it.
          const past = (value: number) =>
            offScaleSide(value, bounds) === null
              ? ""
              : ` ${muted("past the chart's scale")}`;
          const value =
            point.value === null
              ? escapeHtml(noValueText(gapOn(daily, ratio, point.date), label))
              : named(
                  label,
                  `<strong>${escapeHtml(format(point.value))}</strong>${past(point.value)}`
                );
          const twinValue = twin?.[params[0]?.dataIndex ?? -1]?.value;
          const second =
            compare && twin
              ? `<div style="margin-top:2px">${
                  twinValue === null || twinValue === undefined
                    ? muted(
                        noValueText(
                          gapOn(daily, compare.ratio, point.date),
                          compare.label
                        )
                      )
                    : named(
                        compare.label,
                        `<strong>${escapeHtml(format(twinValue))}</strong>${past(twinValue)}`
                      )
                }</div>`
              : "";
          // Approximate where the ratio shown, or the one beside it, reads a
          // figure of the base from a stand-in: Walmart's P/tangible book,
          // not its P/E.
          const standIns = base
            ? [
                ...new Set([
                  ...approximateFigures(base, ratio),
                  ...(compare ? approximateFigures(base, compare.ratio) : []),
                ]),
              ]
            : [];
          const on = base
            ? `<div style="margin-top:2px">${muted(`On ${fiscalLabel(base.fiscal_year, base.fiscal_quarter || null)} figures${standIns.length > 0 ? `, approximate ${standIns.join(", ")}` : ""}`)}</div>`
            : "";
          return `<div>${muted(barLabel(point.date, daily.interval))}</div><div style="margin-top:2px">${value}</div>${second}${on}`;
        },
      },
      series: [
        {
          type: "line" as const,
          data: values,
          connectNulls: false,
          showSymbol: false,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 1.5, color },
          itemStyle: { color },
          emphasis: { disabled: true },
          markLine: {
            silent: true,
            symbol: "none",
            animation: false,
            data: lines,
          },
          ...(band.length
            ? {
                markArea: {
                  silent: true,
                  animation: false,
                  itemStyle: { color: `${theme.textSecondary}1a` },
                  data: band,
                },
              }
            : {}),
        },
        ...(compare && twin
          ? [
              {
                type: "line" as const,
                data: twin.map(p => p.value),
                connectNulls: false,
                showSymbol: false,
                lineStyle: { width: 1.25, color: theme.series[1] },
                itemStyle: { color: theme.series[1] },
                emphasis: { disabled: true },
                z: 1,
              },
            ]
          : []),
        ...edgeSeries(
          values,
          offScale,
          peaks,
          dates,
          bounds,
          color,
          theme.textSecondary,
          format
        ),
        ...(twinValues
          ? edgeSeries(
              twinValues,
              twinOffScale,
              twinPeaks,
              dates,
              bounds,
              theme.series[1],
              theme.textSecondary,
              format
            )
          : []),
        // The stretches the ratio means nothing on: a loss under a P/E,
        // a deficit under P/B. Tinted apart from the band's gray.
        ...(shaded.length
          ? [
              {
                type: "line" as const,
                data: dates.map(() => null),
                silent: true,
                markArea: {
                  silent: true,
                  animation: false,
                  itemStyle: { color: `${theme.series[7]}1f` },
                  data: shaded.map(run => [
                    {
                      xAxis: run.from,
                      label: {
                        show: run.days >= labelFrom,
                        position: "insideTop" as const,
                        formatter: run.label,
                        color: theme.textSecondary,
                        fontSize: 10,
                      },
                    },
                    { xAxis: run.to },
                  ]),
                },
              },
            ]
          : []),
      ],
    } as EChartsOption;
  }, [daily, ratio, unit, label, compare, theme]);

  return (
    <ReactECharts
      option={option}
      notMerge
      style={{ height: 300, width: "100%" }}
      opts={{ renderer: "canvas" }}
    />
  );
}
