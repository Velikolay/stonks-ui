"use client";

import { useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import { formatKpi } from "@/lib/format-kpi";
import type { ChartForm, Period, ViewSeries } from "./kpi-model";
import type { ChartTheme } from "./kpi-theme";

interface KpiChartProps {
  form: ChartForm;
  periods: Period[];
  series: ViewSeries[];
  unit: string;
  theme: ChartTheme;
  /** The period whose sources are shown under the chart. */
  selectedOrder: number | null;
  onSelect: (order: number) => void;
}

/** Bars never fill their slot; the leftover is air. */
const BAR_MAX_WIDTH = 24;
/** Past this many periods a marker on every point is clutter. */
const MARKERS_UP_TO = 24;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface TooltipParam {
  dataIndex: number;
  seriesIndex: number;
}

export function KpiChart({
  form,
  periods,
  series,
  unit,
  theme,
  selectedOrder,
  onSelect,
}: KpiChartProps) {
  // The click handler is attached once; it reads the current periods here.
  const live = useRef({ periods, onSelect });
  live.current = { periods, onSelect };

  const option = useMemo<EChartsOption>(() => {
    const isBars = form === "bars" || form === "stacked";
    const single = series.length === 1;
    const selectedLabel =
      periods.find(p => p.order === selectedOrder)?.label ?? null;
    // The selected period: a band behind its bar, or a hairline through
    // its point. A line drawn over a bar would split the bar in two.
    const marker = (index: number) =>
      index !== 0 || !selectedLabel
        ? {}
        : isBars
          ? {
              markArea: {
                silent: true,
                animation: false,
                itemStyle: { color: "rgba(128,128,128,0.14)" },
                data: [[{ xAxis: selectedLabel }, { xAxis: selectedLabel }]],
              },
            }
          : {
              markLine: {
                silent: true,
                symbol: "none",
                animation: false,
                label: { show: false },
                lineStyle: {
                  color: theme.axis,
                  width: 1,
                  type: "solid" as const,
                },
                data: [{ xAxis: selectedLabel }],
              },
            };

    const chartSeries = series.map((s, index) => {
      const color = theme.series[s.slot % theme.series.length];
      const values = periods.map(p => s.values.get(p.order)?.value ?? null);
      if (isBars) {
        const top = form === "bars" || index === series.length - 1;
        return {
          name: s.name,
          type: "bar" as const,
          stack: form === "stacked" ? "total" : undefined,
          barMaxWidth: BAR_MAX_WIDTH,
          // The data end is rounded and the baseline end square; stacked
          // segments are parted by a gap in the surface color, not a stroke.
          data: values.map(value => ({
            value,
            itemStyle: {
              borderRadius:
                !top || value === null
                  ? 0
                  : value < 0
                    ? [0, 0, 4, 4]
                    : [4, 4, 0, 0],
            },
          })),
          itemStyle: {
            color,
            ...(form === "stacked"
              ? { borderColor: theme.surface, borderWidth: 1 }
              : {}),
          },
          emphasis: { itemStyle: { color, opacity: 0.8 } },
          ...marker(index),
        };
      }
      return {
        name: s.name,
        type: "line" as const,
        data: values,
        connectNulls: false,
        showSymbol: periods.length <= MARKERS_UP_TO,
        symbol: "circle",
        symbolSize: 8,
        lineStyle: {
          width: 2,
          color,
          cap: "round" as const,
          join: "round" as const,
        },
        itemStyle: { color, borderColor: theme.surface, borderWidth: 2 },
        emphasis: { scale: false },
        // One line: its latest value rides the end of the line.
        endLabel: {
          show: single,
          color: theme.text,
          fontSize: 12,
          fontWeight: 600,
          formatter: (p: { value: unknown }) =>
            typeof p.value === "number" ? formatKpi(p.value, unit) : "",
        },
        ...marker(index),
      };
    });

    return {
      animation: false,
      grid: {
        left: 4,
        // Room for the line's end label, or for the last period's label.
        right: !isBars && single ? 64 : 24,
        top: 12,
        bottom: 4,
        containLabel: true,
      },
      xAxis: {
        type: "category",
        data: periods.map(p => p.label),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.axis } },
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          hideOverlap: true,
        },
      },
      yAxis: {
        type: "value",
        // A line may leave zero to show its movement; a bar's length is its
        // value, so bars always start at zero.
        scale: !isBars,
        splitNumber: 4,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          formatter: (value: number) => formatKpi(value, unit, { axis: true }),
        },
        splitLine: { lineStyle: { color: theme.grid, type: "solid" } },
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: theme.surface,
        borderColor: theme.grid,
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: theme.text, fontSize: 12 },
        axisPointer: isBars
          ? { type: "shadow", shadowStyle: { color: "rgba(128,128,128,0.10)" } }
          : {
              type: "line",
              lineStyle: { color: theme.axis, width: 1, type: "solid" },
            },
        formatter: (raw: unknown) => {
          const params = (Array.isArray(raw) ? raw : [raw]) as TooltipParam[];
          if (!params.length) return "";
          const period = periods[params[0].dataIndex];
          if (!period) return "";
          const rows = params
            .map(p => {
              const s = series[p.seriesIndex];
              const value = s?.values.get(period.order);
              if (!s || !value) return "";
              const color = theme.series[s.slot % theme.series.length];
              const key = `<span style="display:inline-block;width:12px;height:2px;border-radius:1px;background:${color};vertical-align:middle;margin-right:6px"></span>`;
              const name = single
                ? ""
                : `<span style="color:${theme.textSecondary};margin-left:8px">${escapeHtml(s.name)}</span>`;
              const note =
                value.source_type === "calculated"
                  ? `<span style="color:${theme.textSecondary};margin-left:8px">calculated</span>`
                  : "";
              return `<div style="margin-top:2px">${key}<strong>${formatKpi(value.value, unit)}</strong>${name}${note}</div>`;
            })
            .filter(Boolean)
            .join("");
          return `<div style="color:${theme.textSecondary}">${escapeHtml(period.label)}</div>${rows}<div style="color:${theme.textSecondary};margin-top:4px;font-size:11px">Click for the source</div>`;
        },
      },
      series: chartSeries,
    } as EChartsOption;
  }, [form, periods, series, unit, theme, selectedOrder]);

  return (
    <ReactECharts
      option={option}
      notMerge
      style={{ height: 220, width: "100%", cursor: "pointer" }}
      opts={{ renderer: "canvas" }}
      onChartReady={chart => {
        // The whole column of a period is its hit target, not the 2px line
        // or the bar's painted pixels.
        chart
          .getZr()
          .on("click", (event: { offsetX: number; offsetY: number }) => {
            const point = [event.offsetX, event.offsetY];
            if (!chart.containPixel("grid", point)) return;
            const [index] = chart.convertFromPixel("grid", point) as number[];
            const period = live.current.periods[Math.round(index)];
            if (period) live.current.onSelect(period.order);
          });
      }}
    />
  );
}
