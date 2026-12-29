"use client";

import { useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import { dayLabel, escapeHtml } from "@/components/prices/price-model";
import { endLabel, fiscalLabel, periodLabel } from "@/lib/fiscal-period";
import type { Surprise } from "@/lib/services/estimates";
import { formatChange, formatEstimate, ownEps } from "./estimate-model";

interface SurprisesChartProps {
  quarters: Surprise[];
  symbol: string;
  /** The quarter whose consensus history is drawn above, marked. */
  selected: { fiscalYear: number; fiscalQuarter: number } | null;
  onPick: (quarter: Surprise) => void;
  theme: ChartTheme;
}

interface TooltipParam {
  dataIndex: number;
}

/** Past this many quarters, a label under every bar is clutter. */
const LABEL_EVERY_UP_TO = 24;

/**
 * Each quarter's EPS as the provider reports it, a bar, with the final
 * consensus before the results as a mark across it: a bar past its mark
 * beat the analysts. Both are on today's share count.
 */
export function SurprisesChart({
  quarters,
  symbol,
  selected,
  onPick,
  theme,
}: SurprisesChartProps) {
  const live = useRef({ quarters, onPick });
  live.current = { quarters, onPick };

  const option = useMemo<EChartsOption>(() => {
    const format = (value: number) => formatEstimate(value, "eps", symbol);
    const labels = quarters.map(q =>
      fiscalLabel(q.fiscal_year, q.fiscal_quarter)
    );
    const beat = theme.series[2];
    const missed = theme.series[7];
    const isSelected = (q: Surprise) =>
      selected !== null &&
      q.fiscal_year === selected.fiscalYear &&
      q.fiscal_quarter === selected.fiscalQuarter;
    return {
      animation: false,
      grid: { left: 4, right: 16, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "category",
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: theme.axis } },
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          hideOverlap: true,
          ...(quarters.length > LABEL_EVERY_UP_TO
            ? {
                // A year's first quarter names the year; the rest are ticks.
                interval: (index: number) =>
                  quarters[index]?.fiscal_quarter === 1,
                formatter: (_: string, index: number) =>
                  `FY${quarters[index]?.fiscal_year ?? ""}`,
              }
            : {}),
        },
      },
      yAxis: {
        type: "value",
        scale: false,
        splitNumber: 4,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          formatter: (value: number) => format(value),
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
        axisPointer: { type: "shadow" },
        formatter: (raw: unknown) => {
          const params = (Array.isArray(raw) ? raw : [raw]) as TooltipParam[];
          const quarter = quarters[params[0]?.dataIndex ?? -1];
          if (!quarter) return "";
          const muted = (text: string) =>
            `<span style="color:${theme.textSecondary}">${escapeHtml(text)}</span>`;
          const label = periodLabel(
            fiscalLabel(quarter.fiscal_year, quarter.fiscal_quarter),
            endLabel(quarter.period_end)
          );
          const rows = [`<div>${muted(label)}</div>`];
          if (quarter.actual !== null) {
            rows.push(
              `<div style="margin-top:2px">Actual <strong>${escapeHtml(format(quarter.actual))}</strong></div>`
            );
          }
          if (quarter.estimate !== null) {
            rows.push(
              `<div>Consensus <strong>${escapeHtml(format(quarter.estimate))}</strong></div>`
            );
          }
          if (quarter.surprise_pct !== null) {
            rows.push(
              `<div>${muted(`Surprise ${formatChange(quarter.surprise_pct * 100)}`)}</div>`
            );
          }
          const own = ownEps(quarter);
          if (own) {
            rows.push(
              `<div>${muted(`The company's ${own.label}: ${format(own.value)}`)}</div>`
            );
          } else if (quarter.basis === "unknown") {
            rows.push(
              `<div>${muted("Follows neither of the company's EPS figures")}</div>`
            );
          }
          if (quarter.reported_on) {
            rows.push(
              `<div>${muted(`Reported ${dayLabel(quarter.reported_on)}`)}</div>`
            );
          }
          rows.push(
            `<div style="margin-top:2px">${muted("Click to see how the consensus moved")}</div>`
          );
          return rows.join("");
        },
      },
      series: [
        {
          type: "bar" as const,
          name: "Actual",
          data: quarters.map(q => ({
            value: q.actual,
            itemStyle: {
              color:
                q.actual === null || q.estimate === null
                  ? theme.axis
                  : q.actual >= q.estimate
                    ? beat
                    : missed,
              opacity: selected === null || isSelected(q) ? 1 : 0.55,
            },
          })),
          barMaxWidth: 18,
          emphasis: { disabled: true },
        },
        {
          type: "scatter" as const,
          name: "Consensus",
          data: quarters.map(q => q.estimate),
          symbol: "rect",
          symbolSize: [quarters.length > 40 ? 6 : 14, 2],
          itemStyle: { color: theme.text },
          emphasis: { disabled: true },
          silent: true,
          z: 3,
        },
      ],
    } as EChartsOption;
  }, [quarters, symbol, selected, theme]);

  return (
    <ReactECharts
      option={option}
      notMerge
      style={{ height: 220, width: "100%", cursor: "pointer" }}
      opts={{ renderer: "canvas" }}
      onChartReady={chart => {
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
            const quarter = live.current.quarters[Math.round(index)];
            if (quarter) live.current.onPick(quarter);
          });
      }}
    />
  );
}
