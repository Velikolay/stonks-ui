"use client";

import { periodLabel } from "@/lib/fiscal-period";
import { useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import type { EChartsOption } from "echarts";
import { formatKpi } from "@/lib/format-kpi";
import {
  ChartForm,
  isGuidanceLayer,
  Layer,
  LAYER_NAMES,
  Period,
  PointValue,
  ViewSeries,
} from "./kpi-model";
import type { ChartTheme } from "./kpi-theme";
import {
  dayLabel,
  formatPrice,
  formatPriceAxis,
  type PeriodPriceLine,
} from "@/components/prices/price-model";

interface KpiChartProps {
  form: ChartForm;
  periods: Period[];
  series: ViewSeries[];
  /** The layers drawn: results, guidance, and proposals in review. */
  layers: Layer[];
  unit: string;
  theme: ChartTheme;
  /** The period whose sources are shown under the chart. */
  selectedOrder: number | null;
  onSelect: (order: number) => void;
  /** Where the share count changed, by period order, on a per-share chart. */
  splits?: SplitMark[];
  /** The periods after the KPI's last result, up to the company's latest. */
  gap?: GapMark | null;
  /** The share price at each period's close, on its own axis; null when off. */
  price?: PeriodPriceLine | null;
}

/**
 * The periods a KPI was not reported in while the company went on reporting:
 * from the first to the last such period's category, shaded and labelled.
 */
export interface GapMark {
  from: string;
  to: string;
  label: string;
  /** How many periods it spans; a narrow band is not labelled. */
  periods: number;
  /** The last period reported, and the company's latest. */
  last: string;
  latest: string;
}

/** A stock split drawn at the first period on the new share count. */
export interface SplitMark {
  order: number;
  label: string;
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

/** A layer's own hue, where one series leaves color free to tell layers apart. */
const LAYER_SLOTS: Record<Layer, number> = {
  result: 0,
  proposed_result: 6,
  guidance: 3,
  proposed_guidance: 4,
};

/**
 * The color of a series in a layer. With one series each layer has its own
 * hue; with members the hue is the member's, guidance is paler and a
 * proposal is striped.
 */
export function layerColor(
  theme: ChartTheme,
  layer: Layer,
  slot: number,
  single: boolean
): string {
  return theme.series[
    (single ? LAYER_SLOTS[layer] : slot) % theme.series.length
  ];
}

export function formatPoint(value: PointValue, unit: string): string {
  if (
    value.low !== null &&
    value.low !== undefined &&
    value.high !== null &&
    value.high !== undefined &&
    value.low !== value.high
  ) {
    return `${formatKpi(value.low, unit)} – ${formatKpi(value.high, unit)}`;
  }
  return formatKpi(value.value, unit);
}

export function KpiChart({
  form,
  periods,
  series,
  layers,
  unit,
  theme,
  selectedOrder,
  onSelect,
  splits = [],
  gap = null,
  price = null,
}: KpiChartProps) {
  // The click handler is attached once; it reads the current periods here.
  const live = useRef({ periods, onSelect });
  live.current = { periods, onSelect };

  const option = useMemo<EChartsOption>(() => {
    const isBars = form === "bars" || form === "stacked";
    const single = series.length === 1;
    // The share price is a line of its own on the right axis, under the
    // KPI's marks; a period with no close (not yet ended, before the
    // listing) leaves a gap.
    const priceValues = price
      ? periods.map(p => price.values.get(p.order)?.close ?? null)
      : [];
    const drawPrice = priceValues.some(v => v !== null);
    const selectedLabel =
      periods.find(p => p.order === selectedOrder)?.label ?? null;
    // A split is a dashed line at the first period on the new share count;
    // the figures either side of it are as first printed. On bars it runs
    // in the gap before that bar, since a line through a bar splits it: a
    // category axis rounds a fractional index, so the gap is a position on
    // a hidden value axis whose -0.5..n-0.5 matches the bars' slots.
    const splitLines = splits.flatMap(split => {
      const index = periods.findIndex(p => p.order >= split.order);
      if (index <= 0) return [];
      return [
        {
          xAxis: isBars ? index - 0.5 : periods[index].label,
          label: {
            show: true,
            formatter: split.label,
            position: "insideEndTop" as const,
            color: theme.textSecondary,
            fontSize: 10,
          },
          lineStyle: {
            color: theme.textSecondary,
            width: 1,
            type: "dashed" as const,
          },
        },
      ];
    });
    const gapLines = isBars ? splitLines : [];
    // The periods not reported: a hatched band with its label, so a chart
    // that stops early reads as stopped, not as the latest period.
    const gapArea = gap
      ? [
          [
            {
              xAxis: gap.from,
              name: gap.label,
              itemStyle: {
                color: "rgba(128,128,128,0.06)",
                borderColor: theme.textSecondary,
                borderWidth: 1,
                borderType: "dashed" as const,
                decal: {
                  symbol: "rect",
                  rotation: -Math.PI / 4,
                  dashArrayX: [1, 0],
                  dashArrayY: [2, 6],
                  color: "rgba(128,128,128,0.18)",
                },
              },
              label: {
                show: gap.periods >= 3,
                position: "insideTop" as const,
                color: theme.textSecondary,
                fontSize: 10,
                overflow: "break" as const,
              },
            },
            { xAxis: gap.to },
          ],
        ]
      : [];
    // The selected period: a band behind its bar, or a hairline through
    // its point. A line drawn over a bar would split the bar in two.
    const marker = (index: number) => {
      if (index !== 0) return {};
      const selectedLine =
        selectedLabel && !isBars
          ? [
              {
                xAxis: selectedLabel,
                label: { show: false },
                lineStyle: {
                  color: theme.axis,
                  width: 1,
                  type: "solid" as const,
                },
              },
            ]
          : [];
      const lines = [...selectedLine, ...(isBars ? [] : splitLines)];
      const areas = [
        ...gapArea,
        ...(selectedLabel && isBars
          ? [[{ xAxis: selectedLabel }, { xAxis: selectedLabel }]]
          : []),
      ];
      return {
        ...(areas.length
          ? {
              markArea: {
                silent: true,
                animation: false,
                itemStyle: { color: "rgba(128,128,128,0.14)" },
                data: areas,
              },
            }
          : {}),
        ...(lines.length
          ? {
              markLine: {
                silent: true,
                symbol: "none",
                animation: false,
                data: lines,
              },
            }
          : {}),
      };
    };

    // One chart series per layer and member: a layer's members stack into
    // one column, and the layers stand side by side.
    // On a line, proposed results join the results' line: a proposal fills
    // its period and only its dot and the segments touching it change
    // color. A proposal for a period that has a result stays its own dot.
    const joined =
      !isBars &&
      layers.includes("result") &&
      layers.includes("proposed_result");
    const conflicts = (s: ViewSeries) =>
      [...s.layers.proposed_result.keys()].some(order => s.values.has(order));
    const entries = layers.flatMap(layer =>
      series
        .filter(s => s.layers[layer].size > 0)
        .filter(s => !(joined && layer === "proposed_result") || conflicts(s))
        .map(s => ({ s, layer }))
    );
    /** The figure an entry draws for a period, and the layer it is from. */
    const pointOf = (
      s: ViewSeries,
      layer: Layer,
      order: number
    ): { value: PointValue; layer: Layer } | null => {
      if (joined && layer === "result") {
        const result = s.values.get(order);
        if (result) return { value: result, layer: "result" };
        const proposal = s.layers.proposed_result.get(order);
        return proposal ? { value: proposal, layer: "proposed_result" } : null;
      }
      if (joined && layer === "proposed_result" && !s.values.has(order)) {
        return null;
      }
      const value = s.layers[layer].get(order);
      return value ? { value, layer } : null;
    };
    const visualMaps: object[] = [];
    const lastOfLayer = new Map(entries.map((e, i) => [e.layer, i]));

    const chartSeries = entries.map(({ s, layer }, index) => {
      const color = layerColor(theme, layer, s.slot, single);
      const proposed =
        layer === "proposed_result" || layer === "proposed_guidance";
      const faded = !single && isGuidanceLayer(layer);
      const values = periods.map(
        p => pointOf(s, layer, p.order)?.value.value ?? null
      );
      const name =
        layers.length > 1 ? `${s.name} · ${LAYER_NAMES[layer]}` : s.name;
      if (isBars) {
        const top = form === "bars" || lastOfLayer.get(layer) === index;
        return {
          name,
          type: "bar" as const,
          stack: form === "stacked" ? layer : undefined,
          barMaxWidth: BAR_MAX_WIDTH,
          barGap: "15%",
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
            opacity: faded ? 0.5 : 1,
            ...(proposed && !single
              ? {
                  decal: {
                    symbol: "rect",
                    rotation: Math.PI / 4,
                    dashArrayX: [1, 0],
                    dashArrayY: [3, 3],
                    color: theme.surface,
                  },
                }
              : {}),
            ...(form === "stacked"
              ? { borderColor: theme.surface, borderWidth: 1 }
              : {}),
          },
          emphasis: { itemStyle: { color, opacity: 0.8 } },
          ...marker(index),
        };
      }
      const result = layer === "result";
      // The joined line: proposed points and the segments either side of
      // them take the proposal's color.
      let data: unknown[] = values;
      if (joined && result) {
        const proposalColor = single
          ? layerColor(theme, "proposed_result", 0, true)
          : `${color}66`;
        const proposedAt = periods
          .map((p, i) =>
            pointOf(s, "result", p.order)?.layer === "proposed_result" ? i : -1
          )
          .filter(i => i >= 0);
        data = values.map((value, i) =>
          proposedAt.includes(i)
            ? {
                value,
                symbol: "emptyCircle",
                itemStyle: {
                  color: proposalColor,
                  borderColor: single ? proposalColor : color,
                },
              }
            : value
        );
        if (proposedAt.length) {
          visualMaps.push({
            type: "piecewise",
            show: false,
            seriesIndex: index,
            dimension: 0,
            pieces: proposedAt.map(i => ({
              gt: i - 1,
              lt: i + 1,
              color: proposalColor,
            })),
            outOfRange: { color },
          });
        }
      }
      const segmented =
        joined &&
        result &&
        s.layers.proposed_result.size > 0 &&
        data.some(d => typeof d === "object" && d !== null);
      return {
        name: joined && result ? s.name : name,
        type: "line" as const,
        data,
        // Guidance and proposals are sparse; a line joins what there is.
        // Proposals beside a result are dots only.
        connectNulls: !result,
        showSymbol:
          !result ||
          periods.length <= MARKERS_UP_TO ||
          (joined && s.layers.proposed_result.size > 0),
        symbol: isGuidanceLayer(layer)
          ? proposed
            ? "emptyDiamond"
            : "diamond"
          : proposed
            ? "emptyCircle"
            : "circle",
        symbolSize: result ? 8 : 9,
        lineStyle: {
          width: joined && layer === "proposed_result" ? 0 : 2,
          // A joined line takes its colors from its visual map, segment by
          // segment; a color here would paint over them.
          ...(segmented ? {} : { color }),
          opacity: faded ? 0.6 : 1,
          type: result
            ? ("solid" as const)
            : proposed
              ? ("dotted" as const)
              : ("dashed" as const),
          cap: "round" as const,
          join: "round" as const,
        },
        itemStyle: {
          color,
          borderColor: proposed ? color : theme.surface,
          borderWidth: 2,
        },
        emphasis: { scale: false },
        // One line: its latest value rides the end of the line.
        endLabel: {
          show: single && result && !drawPrice,
          color: theme.text,
          fontSize: 12,
          fontWeight: 600,
          formatter: (p: { value: unknown }) =>
            typeof p.value === "number" ? formatKpi(p.value, unit) : "",
        },
        ...marker(index),
      };
    });

    const priceSeries = drawPrice
      ? [
          {
            name: "Share price",
            type: "line" as const,
            yAxisIndex: 1,
            data: priceValues,
            z: 1,
            silent: true,
            showSymbol: false,
            connectNulls: false,
            lineStyle: { width: 1.5, color: theme.textSecondary, opacity: 0.8 },
            itemStyle: { color: theme.textSecondary },
            emphasis: { disabled: true },
          },
        ]
      : [];
    /** The tooltip's price line for a period: its close, and the day. */
    const priceRow = (order: number) => {
      const close = price?.values.get(order);
      if (!drawPrice || !close) return "";
      return `<div style="margin-top:4px;color:${theme.textSecondary}">Share price <strong style="color:${theme.text}">${escapeHtml(formatPrice(close.close, price?.currency ?? null))}</strong> · close of ${escapeHtml(dayLabel(close.close_date))}</div>`;
    };

    return {
      animation: false,
      grid: {
        left: 4,
        // Room for the line's end label, or for the last period's label.
        right:
          !isBars && single && layers.includes("result") && !drawPrice
            ? 64
            : 24,
        top: 12,
        bottom: 4,
        containLabel: true,
      },
      xAxis: [
        {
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
        ...(gapLines.length
          ? [
              {
                type: "value" as const,
                show: false,
                min: -0.5,
                max: periods.length - 0.5,
              },
            ]
          : []),
      ],
      yAxis: [
        {
          type: "value",
          // A line may leave zero to show its movement; a bar's length is its
          // value, so bars always start at zero.
          scale: !isBars,
          splitNumber: 4,
          axisLabel: {
            color: theme.textSecondary,
            fontSize: 11,
            formatter: (value: number) =>
              formatKpi(value, unit, { axis: true }),
          },
          splitLine: { lineStyle: { color: theme.grid, type: "solid" } },
        },
        ...(drawPrice
          ? [
              {
                type: "value" as const,
                position: "right" as const,
                scale: true,
                splitNumber: 4,
                axisLabel: {
                  color: theme.textSecondary,
                  fontSize: 11,
                  formatter: (value: number) =>
                    formatPriceAxis(value, price?.currency ?? null),
                },
                splitLine: { show: false },
              },
            ]
          : []),
      ],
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
              const entry = entries[p.seriesIndex];
              if (!entry) return "";
              const { s } = entry;
              const point = pointOf(s, entry.layer, period.order);
              if (!point) return "";
              const { value } = point;
              const color = layerColor(theme, point.layer, s.slot, single);
              const key = `<span style="display:inline-block;width:12px;height:2px;border-radius:1px;background:${color};vertical-align:middle;margin-right:6px"></span>`;
              const labels = [
                single ? "" : s.name,
                layers.length > 1 ? LAYER_NAMES[point.layer] : "",
                value.source_type === "calculated" ? "calculated" : "",
              ].filter(Boolean);
              const name = labels.length
                ? `<span style="color:${theme.textSecondary};margin-left:8px">${escapeHtml(labels.join(" · "))}</span>`
                : "";
              return `<div style="margin-top:2px">${key}<strong>${escapeHtml(formatPoint(value, unit))}</strong>${name}</div>`;
            })
            .filter(Boolean)
            .join("");
          if (!rows) {
            return `<div style="color:${theme.textSecondary}">${escapeHtml(periodLabel(period.label, period.end))}</div><div style="margin-top:2px">Not reported</div>${priceRow(period.order)}`;
          }
          return `<div style="color:${theme.textSecondary}">${escapeHtml(periodLabel(period.label, period.end))}</div>${rows}${priceRow(period.order)}<div style="color:${theme.textSecondary};margin-top:4px;font-size:11px">Click for the source</div>`;
        },
      },
      series: gapLines.length
        ? [
            ...chartSeries,
            ...priceSeries,
            // Carries the split lines that sit between bars; it draws no data.
            {
              type: "line" as const,
              xAxisIndex: 1,
              data: [],
              silent: true,
              markLine: {
                silent: true,
                symbol: "none",
                animation: false,
                data: gapLines,
              },
            },
          ]
        : [...chartSeries, ...priceSeries],
      ...(visualMaps.length ? { visualMap: visualMaps } : {}),
    } as EChartsOption;
  }, [
    form,
    periods,
    series,
    layers,
    unit,
    theme,
    selectedOrder,
    splits,
    gap,
    price,
  ]);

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
            // The category axis, not the grid: a bar chart with a split has a
            // second, hidden x axis for the split lines.
            const index = chart.convertFromPixel(
              { xAxisIndex: 0 },
              event.offsetX
            ) as number;
            const period = live.current.periods[Math.round(index)];
            if (period) live.current.onSelect(period.order);
          });
      }}
    />
  );
}
