"use client";

import { useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import { dayLabel, escapeHtml } from "@/components/prices/price-model";
import type {
  EstimateMetric,
  EstimateOrigin,
  Surprise,
} from "@/lib/services/estimates";
import {
  axisDigits,
  formatEstimate,
  ORIGIN_NAMES,
  originLabel,
  type Step,
  stepOn,
  stepPoints,
} from "./estimate-model";

/** The origins in the order their markers are drawn and named; a new
 * origin goes last, so the others keep their colors. */
export const ORIGIN_ORDER: EstimateOrigin[] = [
  "provider",
  "trend",
  "archive",
  "manual",
  "history",
  "archive_trend",
  "other_site",
];

/** An origin's marker color: the line's own hue is kept for the line. */
export function originColor(origin: EstimateOrigin, theme: ChartTheme): string {
  return theme.series[1 + ORIGIN_ORDER.indexOf(origin)] ?? theme.axis;
}

interface RevisionsChartProps {
  steps: Step[];
  metric: EstimateMetric;
  symbol: string;
  /** The day the period's results came out, else the day expected. */
  resultsOn: string | null;
  resultsExpected: boolean;
  /** A quarter's actual, for EPS. */
  surprise: Surprise | null;
  /** The step a click picked, marked on the chart. */
  picked: Step | null;
  onPick: (step: Step) => void;
  theme: ChartTheme;
}

interface AxisParam {
  axisValue?: number | string;
}

function isoOf(value: number | string): string {
  return typeof value === "number"
    ? new Date(value).toISOString().slice(0, 10)
    : value.slice(0, 10);
}

/**
 * A period's consensus as it was known on each day: a step line held from
 * each snapshot to the next, broken where none was seen within the stale
 * days, between the analysts' lowest and highest; each snapshot's first day marked by where
 * it came from, and the day the results came out with a quarter's actual.
 */
export function RevisionsChart({
  steps,
  metric,
  symbol,
  resultsOn,
  resultsExpected,
  surprise,
  picked,
  onPick,
  theme,
}: RevisionsChartProps) {
  const live = useRef({ steps, onPick });
  live.current = { steps, onPick };

  const option = useMemo<EChartsOption>(() => {
    const color = theme.series[0];
    const format = (value: number) => formatEstimate(value, metric, symbol);
    const actual =
      surprise && metric === "eps" && surprise.actual !== null
        ? surprise.actual
        : null;
    const lines = [
      ...(resultsOn
        ? [
            {
              xAxis: resultsOn,
              label: {
                show: true,
                position: "insideEndTop" as const,
                formatter: resultsExpected ? "Results expected" : "Results",
                color: theme.textSecondary,
                fontSize: 10,
              },
              lineStyle: {
                color: theme.axis,
                width: 1,
                type: "dotted" as const,
              },
            },
          ]
        : []),
      ...(picked
        ? [
            {
              xAxis: picked.start,
              label: { show: false },
              lineStyle: { color: theme.text, width: 1 },
            },
          ]
        : []),
    ];
    const origins = ORIGIN_ORDER.filter(origin =>
      steps.some(s => s.snapshot.origin === origin)
    );
    // The axis tells its labels apart over the span it draws.
    const values = steps.flatMap(s =>
      [s.snapshot.mean, s.snapshot.low, s.snapshot.high].filter(
        (v): v is number => v !== null
      )
    );
    if (actual !== null) values.push(actual);
    const digits = axisDigits(
      values.length ? Math.max(...values) - Math.min(...values) : 0
    );
    const range = (value: (s: Step["snapshot"]) => number | null) => ({
      type: "line" as const,
      data: stepPoints(steps, value),
      step: "end" as const,
      connectNulls: false,
      showSymbol: false,
      lineStyle: {
        width: 1,
        color: theme.textSecondary,
        type: "dashed" as const,
        opacity: 0.6,
      },
      emphasis: { disabled: true },
      silent: true,
    });
    const days = steps.flatMap(s => [s.start, s.end]);
    if (resultsOn) days.push(resultsOn);
    const first = days.reduce((a, b) => (a < b ? a : b), days[0]);
    const last = days.reduce((a, b) => (a > b ? a : b), days[0]);

    return {
      animation: false,
      grid: { left: 4, right: 16, top: 16, bottom: 4, containLabel: true },
      xAxis: {
        type: "time",
        min: first,
        max: last,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.axis } },
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          hideOverlap: true,
        },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 4,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          formatter: (value: number) =>
            formatEstimate(value, metric, symbol, digits),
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
          snap: false,
          lineStyle: { color: theme.axis, width: 1 },
        },
        formatter: (raw: unknown) => {
          const params = (Array.isArray(raw) ? raw : [raw]) as AxisParam[];
          const at = params[0]?.axisValue;
          if (at === undefined) return "";
          const day = isoOf(at);
          const muted = (text: string) =>
            `<span style="color:${theme.textSecondary}">${escapeHtml(text)}</span>`;
          const step = stepOn(live.current.steps, day);
          const parts = [`<div>${muted(dayLabel(day))}</div>`];
          if (step) {
            const s = step.snapshot;
            parts.push(
              `<div style="margin-top:2px"><strong>${escapeHtml(format(s.mean))}</strong>${
                s.low !== null && s.high !== null
                  ? ` ${muted(`range ${format(s.low)} – ${format(s.high)}`)}`
                  : ""
              }</div>`
            );
            const said = [
              s.analysts !== null ? `${s.analysts} analysts` : null,
              originLabel(s.origin, s.source),
              s.as_of === s.seen_through
                ? `seen ${dayLabel(s.as_of)}`
                : `seen ${dayLabel(s.as_of)} to ${dayLabel(s.seen_through)}`,
            ].filter(Boolean) as string[];
            parts.push(
              `<div style="margin-top:2px">${muted(said.join(" · "))}</div>`
            );
            parts.push(
              `<div style="margin-top:2px">${muted("Click for its source")}</div>`
            );
          } else {
            parts.push(
              `<div style="margin-top:2px">${muted("No consensus known on this day")}</div>`
            );
          }
          if (actual !== null && resultsOn === day) {
            parts.push(
              `<div style="margin-top:2px">Actual <strong>${escapeHtml(format(actual))}</strong></div>`
            );
          }
          return parts.join("");
        },
      },
      series: [
        {
          type: "line" as const,
          name: "Consensus",
          data: stepPoints(steps, s => s.mean),
          step: "end",
          connectNulls: false,
          showSymbol: false,
          lineStyle: { width: 1.5, color },
          itemStyle: { color },
          emphasis: { disabled: true },
          markLine: {
            silent: true,
            symbol: "none",
            animation: false,
            data: lines,
          },
          z: 2,
        },
        { ...range(s => s.low), name: "Lowest" },
        { ...range(s => s.high), name: "Highest" },
        ...origins.map(origin => ({
          type: "scatter" as const,
          name: ORIGIN_NAMES[origin],
          data: steps
            .filter(s => s.snapshot.origin === origin)
            .map(s => [s.start, s.snapshot.mean]),
          symbolSize: 5,
          itemStyle: { color: originColor(origin, theme) },
          emphasis: { disabled: true },
          silent: true,
          z: 3,
        })),
        ...(actual !== null && resultsOn
          ? [
              {
                type: "scatter" as const,
                name: "Actual",
                data: [[resultsOn, actual]],
                symbol: "diamond",
                symbolSize: 11,
                itemStyle: { color: theme.text },
                label: {
                  show: true,
                  position: "right" as const,
                  formatter: `Actual ${format(actual)}`,
                  color: theme.text,
                  fontSize: 11,
                },
                silent: true,
                z: 4,
              },
            ]
          : []),
      ],
    } as EChartsOption;
  }, [
    steps,
    metric,
    symbol,
    resultsOn,
    resultsExpected,
    surprise,
    picked,
    theme,
  ]);

  return (
    <ReactECharts
      option={option}
      notMerge
      style={{ height: 300, width: "100%", cursor: "pointer" }}
      opts={{ renderer: "canvas" }}
      onChartReady={chart => {
        chart
          .getZr()
          .on("click", (event: { offsetX: number; offsetY: number }) => {
            if (!chart.containPixel("grid", [event.offsetX, event.offsetY])) {
              return;
            }
            const at = chart.convertFromPixel(
              { xAxisIndex: 0 },
              event.offsetX
            ) as number;
            const step = stepOn(live.current.steps, isoOf(at));
            if (step) live.current.onPick(step);
          });
      }}
    />
  );
}
