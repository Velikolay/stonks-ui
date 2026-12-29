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
  axisBounds,
  dailyPoints,
  formatRatio,
  newPeriods,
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

/**
 * A market ratio on every trading day of the window, sampled as the price
 * chart samples its bars: the line, the window's median dashed with the band
 * of its middle half behind it, and a dotted line where a new fiscal
 * period's figures took effect, so a step in the ratio reads as results
 * rather than the market.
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
          const value =
            point.value === null
              ? named(
                  label,
                  "No value: no figures yet, or a denominator at or below zero"
                )
              : named(
                  label,
                  `<strong>${escapeHtml(formatRatio(point.value, unit, currency))}</strong>`
                );
          const twinValue = twin?.[params[0]?.dataIndex ?? -1]?.value;
          const second =
            compare && twin
              ? `<div style="margin-top:2px">${named(
                  compare.label,
                  twinValue === null || twinValue === undefined
                    ? muted("no value")
                    : `<strong>${escapeHtml(formatRatio(twinValue, unit, currency))}</strong>`
                )}</div>`
              : "";
          const on = base
            ? `<div style="margin-top:2px">${muted(`On ${fiscalLabel(base.fiscal_year, base.fiscal_quarter || null)} figures${base.approximate ? ", approximate" : ""}`)}</div>`
            : "";
          return `<div>${muted(barLabel(point.date, daily.interval))}</div><div style="margin-top:2px">${value}</div>${second}${on}`;
        },
      },
      series: [
        {
          type: "line" as const,
          data: points.map(p => p.value),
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
