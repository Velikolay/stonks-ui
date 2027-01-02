"use client";

import { useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import { endLabel, fiscalLabel, periodLabel } from "@/lib/fiscal-period";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import { escapeHtml } from "@/components/prices/price-model";
import type { RatioGranularity, RatioUnit } from "@/lib/services/ratios";
import {
  APPROXIMATE_PERIOD,
  formatRatio,
  ordersBetween,
  periodOfOrder,
  type RatioPoint,
} from "./ratio-model";

interface RatioChartProps {
  points: RatioPoint[];
  granularity: RatioGranularity;
  unit: RatioUnit;
  bars: boolean;
  theme: ChartTheme;
  /** The basis not shown, named in the tooltip where a period differs. */
  otherBasisName: string;
  selectedOrder: number | null;
  onSelect: (order: number) => void;
}

/** Bars never fill their slot; the leftover is air. */
const BAR_MAX_WIDTH = 24;
/** Past this many periods a marker on every point is clutter. */
const MARKERS_UP_TO = 24;

interface TooltipParam {
  dataIndex: number;
}

/** "Q3 FY26", "TTM to Q3 FY26" or "FY2026", with the month it ends in. */
export function pointLabel(
  point: Pick<RatioPoint, "fiscalYear" | "fiscalQuarter" | "periodEnd">,
  granularity: RatioGranularity
): string {
  const fiscal = fiscalLabel(point.fiscalYear, point.fiscalQuarter || null);
  return periodLabel(
    granularity === "ttm" ? `TTM to ${fiscal}` : fiscal,
    endLabel(point.periodEnd)
  );
}

/**
 * One ratio over its periods: a line for a level (a margin, a multiple), bars
 * around zero for growth and amounts. Every period between the first and the
 * last is a slot, so a period with no value is a gap rather than skipped.
 */
export function RatioChart({
  points,
  granularity,
  unit,
  bars,
  theme,
  otherBasisName,
  selectedOrder,
  onSelect,
}: RatioChartProps) {
  const orders = useMemo(() => ordersBetween(points), [points]);
  // The click handler is attached once; it reads the current periods here.
  const live = useRef({ orders, onSelect });
  live.current = { orders, onSelect };

  const option = useMemo<EChartsOption>(() => {
    const byOrder = new Map(points.map(p => [p.order, p]));
    const labels = orders.map(order => {
      const { fiscalYear, fiscalQuarter } = periodOfOrder(order, granularity);
      return fiscalLabel(fiscalYear, fiscalQuarter || null);
    });
    const currency = points.find(p => p.currency)?.currency ?? null;
    const color = theme.series[0];
    const pale = `${color}80`;
    const selectedIndex =
      selectedOrder === null ? -1 : orders.indexOf(selectedOrder);
    const selectedLabel = selectedIndex >= 0 ? labels[selectedIndex] : null;
    const values = orders.map(order => byOrder.get(order) ?? null);
    // A value with no neighbour draws no line: a 20-F filer's TTM exists
    // at its year ends alone. It gets a dot of its own where the line shows
    // no markers.
    const isolated = values.map(
      (p, i) => p !== null && !values[i - 1] && !values[i + 1]
    );

    const mark = selectedLabel
      ? bars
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
              data: [
                {
                  xAxis: selectedLabel,
                  label: { show: false },
                  lineStyle: { color: theme.axis, width: 1, type: "solid" },
                },
              ],
            },
          }
      : {};

    // An approximate value (an input stands in for a figure the company
    // does not print) is drawn paler, a hollow point on a line.
    const series = bars
      ? {
          type: "bar" as const,
          barMaxWidth: BAR_MAX_WIDTH,
          data: values.map(p =>
            p
              ? {
                  value: p.value,
                  itemStyle: {
                    color: p.approximate ? pale : color,
                    borderRadius: p.value < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0],
                  },
                }
              : { value: null }
          ),
          emphasis: { itemStyle: { opacity: 0.8 } },
          ...mark,
        }
      : {
          type: "line" as const,
          data: values.map(p =>
            p
              ? {
                  value: p.value,
                  ...(p.approximate
                    ? {
                        symbol: "emptyCircle",
                        itemStyle: { color: theme.surface, borderColor: color },
                      }
                    : {}),
                }
              : { value: null }
          ),
          connectNulls: false,
          showSymbol: orders.length <= MARKERS_UP_TO,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { width: 2, color, cap: "round", join: "round" },
          itemStyle: { color, borderColor: theme.surface, borderWidth: 2 },
          emphasis: { scale: false },
          endLabel: {
            show: true,
            color: theme.text,
            fontSize: 12,
            fontWeight: 600,
            formatter: (p: { value: unknown }) =>
              typeof p.value === "number"
                ? formatRatio(p.value, unit, currency)
                : "",
          },
          ...mark,
        };

    return {
      animation: false,
      grid: {
        left: 4,
        right: bars ? 16 : 72,
        top: 12,
        bottom: 4,
        containLabel: true,
      },
      xAxis: {
        type: "category",
        data: labels,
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
        scale: !bars,
        splitNumber: 4,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          formatter: (value: number) =>
            formatRatio(value, unit, currency, { axis: true }),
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
        axisPointer: bars
          ? { type: "shadow", shadowStyle: { color: "rgba(128,128,128,0.10)" } }
          : {
              type: "line",
              lineStyle: { color: theme.axis, width: 1, type: "solid" },
            },
        formatter: (raw: unknown) => {
          const params = (Array.isArray(raw) ? raw : [raw]) as TooltipParam[];
          const order = orders[params[0]?.dataIndex ?? -1];
          if (order === undefined) return "";
          const point = byOrder.get(order);
          const muted = (text: string) =>
            `<span style="color:${theme.textSecondary}">${escapeHtml(text)}</span>`;
          if (!point) {
            const { fiscalYear, fiscalQuarter } = periodOfOrder(
              order,
              granularity
            );
            return `<div>${muted(pointLabel({ fiscalYear, fiscalQuarter, periodEnd: null }, granularity))}</div><div style="margin-top:2px">No value</div>`;
          }
          const lines = [
            `<div>${muted(pointLabel(point, granularity))}</div>`,
            `<div style="margin-top:2px"><strong>${escapeHtml(formatRatio(point.value, unit, point.currency))}</strong></div>`,
          ];
          if (point.other !== null) {
            lines.push(
              `<div style="margin-top:2px">${muted(`${otherBasisName}: `)}${escapeHtml(formatRatio(point.other, unit, point.currency))}</div>`
            );
          }
          if (point.approximate) {
            lines.push(
              `<div style="margin-top:2px">${muted(`Approximate: ${APPROXIMATE_PERIOD}`)}</div>`
            );
          }
          lines.push(
            `<div style="margin-top:4px;font-size:11px">${muted("Click for its figures and sources")}</div>`
          );
          return lines.join("");
        },
      },
      series: [
        series,
        ...(!bars && orders.length > MARKERS_UP_TO && isolated.some(Boolean)
          ? [
              {
                type: "scatter" as const,
                silent: true,
                symbolSize: 6,
                itemStyle: { color },
                data: values.map((p, i) => (isolated[i] && p ? p.value : null)),
              },
            ]
          : []),
      ],
    } as EChartsOption;
  }, [
    points,
    orders,
    granularity,
    unit,
    bars,
    theme,
    otherBasisName,
    selectedOrder,
  ]);

  return (
    <ReactECharts
      option={option}
      notMerge
      style={{ height: 200, width: "100%", cursor: "pointer" }}
      opts={{ renderer: "canvas" }}
      onChartReady={chart => {
        // The whole column of a period is its hit target, not the 2px line
        // or the bar's painted pixels.
        chart
          .getZr()
          .on("click", (event: { offsetX: number; offsetY: number }) => {
            if (!chart.containPixel("grid", [event.offsetX, event.offsetY])) {
              return;
            }
            const index = chart.convertFromPixel(
              { xAxisIndex: 0 },
              event.offsetX
            ) as number;
            const order = live.current.orders[Math.round(index)];
            if (order !== undefined) live.current.onSelect(order);
          });
      }}
    />
  );
}
