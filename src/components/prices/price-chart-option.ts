import type { EChartsOption } from "echarts";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import type {
  PriceEvent,
  PriceEventKind,
  PriceSeries,
} from "@/lib/services/prices";
import {
  axisDateFormatter,
  axisLabelIndexes,
  barLabel,
  escapeHtml,
  EVENT_KINDS,
  EVENT_NAMES,
  eventsByBar,
  formatChange,
  formatPrice,
  formatPriceAxis,
  formatVolume,
  type PriceForm,
} from "./price-model";

/**
 * The price chart as one ECharts option: the price (a line or candles), a
 * lane of markers for releases, filings, splits and dividends, and volume,
 * on one date axis. A category axis of bar dates leaves out the days with no
 * trading, so a weekend is no gap.
 */
export interface PriceChartInput {
  series: PriceSeries;
  events: PriceEvent[];
  kinds: ReadonlySet<PriceEventKind>;
  form: PriceForm;
  log: boolean;
  theme: ChartTheme;
}

export interface PriceChart {
  option: EChartsOption;
  height: number;
  /** The events each bar holds, for the click on a marker. */
  placed: PriceEvent[][];
}

/** The axis labels' column; fixed, so the three panes line up. */
const LEFT = 76;
const RIGHT = 16;
const PRICE_HEIGHT = 300;
const LANE_ROW = 18;
const VOLUME_HEIGHT = 64;
const GAP = 14;
const BOTTOM = 28;

/** Each marker kind's hue; a split is drawn as the split lines are. */
export function kindColor(theme: ChartTheme, kind: PriceEventKind): string {
  switch (kind) {
    case "earnings":
      return theme.series[1];
    case "filing":
      return theme.series[6];
    case "dividend":
      return theme.series[2];
    default:
      return theme.text;
  }
}

const KIND_SYMBOLS: Record<PriceEventKind, string> = {
  earnings: "circle",
  filing: "rect",
  split: "diamond",
  dividend: "triangle",
};

interface TooltipParam {
  /** The category, a bar's date, whichever pane is hovered. */
  axisValue?: string | number;
}

export function priceChartOption({
  series,
  events,
  kinds,
  form,
  log,
  theme,
}: PriceChartInput): PriceChart {
  const { bars, currency } = series;
  const dates = bars.map(b => b.date);
  const barIndex = new Map(dates.map((date, index) => [date, index]));
  const placed = eventsByBar(bars, events, series.start, kinds);
  // As traded, the bar of a split moves by the split: it gets no change.
  const splitBars = new Set(
    eventsByBar(bars, events, series.start, new Set(["split"])).flatMap(
      (list, index) => (list.length ? [index] : [])
    )
  );
  // Only the kinds shown that the window holds get a row in the lane.
  const lane = EVENT_KINDS.filter(
    kind =>
      kinds.has(kind) && placed.some(list => list.some(e => e.kind === kind))
  );
  const laneHeight = lane.length * LANE_ROW;
  const laneTop = 8 + PRICE_HEIGHT + GAP;
  const volumeTop = laneTop + (lane.length ? laneHeight + GAP : 0);
  const height = volumeTop + VOLUME_HEIGHT + BOTTOM;

  const up = theme.series[2];
  const down = theme.series[7];
  const line = theme.series[0];
  const dateLabel = axisDateFormatter(series.start, series.end);
  const labelled = axisLabelIndexes(dates, series.start, series.end);
  const price = (value: number) => formatPrice(value, currency);

  // A split is a dashed line through the price at its bar: as traded, the
  // price steps there; adjusted, it shows where the share count changed.
  const splitLines = placed.flatMap((list, index) =>
    list
      .filter(e => e.kind === "split")
      .map(e => ({
        xAxis: dates[index],
        label: {
          show: true,
          formatter: `${e.new_shares ?? ""}:${e.old_shares ?? ""}`,
          position: "insideEndTop" as const,
          color: theme.textSecondary,
          fontSize: 10,
        },
        lineStyle: {
          color: theme.textSecondary,
          width: 1,
          type: "dashed" as const,
        },
      }))
  );
  // The close before the window: what the change over the range is from.
  const baseline =
    series.previous_close !== null
      ? [
          {
            yAxis: series.previous_close,
            label: { show: false },
            lineStyle: {
              color: theme.axis,
              width: 1,
              type: "dotted" as const,
            },
          },
        ]
      : [];
  const markLine = {
    silent: true,
    symbol: "none",
    animation: false,
    data: [...splitLines, ...baseline],
  };

  const priceSeries =
    form === "candles"
      ? {
          name: "Price",
          type: "candlestick" as const,
          xAxisIndex: 0,
          yAxisIndex: 0,
          // ECharts reads a candle as open, close, low, high.
          data: bars.map(b => [b.open, b.close, b.low, b.high]),
          barMaxWidth: 12,
          itemStyle: {
            color: up,
            color0: down,
            borderColor: up,
            borderColor0: down,
          },
          markLine,
        }
      : {
          name: "Price",
          type: "line" as const,
          xAxisIndex: 0,
          yAxisIndex: 0,
          data: bars.map(b => b.close),
          showSymbol: false,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 1.5, color: line },
          itemStyle: { color: line },
          areaStyle: log
            ? undefined
            : {
                color: {
                  type: "linear" as const,
                  x: 0,
                  y: 0,
                  x2: 0,
                  y2: 1,
                  colorStops: [
                    { offset: 0, color: `${line}33` },
                    { offset: 1, color: `${line}00` },
                  ],
                },
                // From the window's low, not from zero, as the axis is.
                origin: "start" as const,
              },
          emphasis: { disabled: true },
          markLine,
        };

  const laneData = placed.flatMap((list, index) =>
    lane.flatMap((kind, row) => {
      const hits = list.filter(e => e.kind === kind);
      if (!hits.length) return [];
      return [
        {
          value: [index, row],
          // Read back by the click, which opens this kind's document.
          kind,
          symbol: KIND_SYMBOLS[kind],
          symbolSize: hits.length > 1 ? 10 : 8,
          itemStyle: { color: kindColor(theme, kind) },
        },
      ];
    })
  );

  const axisCommon = {
    type: "category" as const,
    data: dates,
    boundaryGap: true,
    axisTick: { show: false },
    axisLine: { lineStyle: { color: theme.axis } },
  };
  const gridIndexes = lane.length ? [0, 1, 2] : [0, 1];
  const volumeGrid = lane.length ? 2 : 1;

  const option: EChartsOption = {
    animation: false,
    axisPointer: {
      link: [{ xAxisIndex: "all" }],
      lineStyle: { color: theme.axis, width: 1 },
      label: { show: false },
    },
    grid: [
      { left: LEFT, right: RIGHT, top: 8, height: PRICE_HEIGHT },
      ...(lane.length
        ? [{ left: LEFT, right: RIGHT, top: laneTop, height: laneHeight }]
        : []),
      { left: LEFT, right: RIGHT, top: volumeTop, height: VOLUME_HEIGHT },
    ],
    xAxis: gridIndexes.map(gridIndex => ({
      ...axisCommon,
      gridIndex,
      axisLabel:
        gridIndex === volumeGrid
          ? {
              color: theme.textSecondary,
              fontSize: 11,
              hideOverlap: true,
              // Months or years, at the bar each begins on; days are
              // spaced by the axis itself.
              ...(labelled
                ? { interval: (index: number) => labelled.has(index) }
                : {}),
              formatter: (value: string) => dateLabel(value),
            }
          : { show: false },
      axisLine: {
        show: gridIndex !== 1 || !lane.length,
        lineStyle: { color: theme.axis },
      },
    })),
    yAxis: [
      {
        type: log ? "log" : "value",
        gridIndex: 0,
        scale: true,
        // A log axis otherwise rounds out to whole powers of ten: a year
        // between 165 and 260 would sit in a fifth of a 100-1,000 pane.
        ...(log
          ? {
              min: (extent: { min: number }) => extent.min,
              max: (extent: { max: number }) => extent.max,
            }
          : {}),
        splitNumber: 4,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 11,
          formatter: (value: number) => formatPriceAxis(value, currency),
        },
        splitLine: { lineStyle: { color: theme.grid } },
      },
      ...(lane.length
        ? [
            {
              type: "category" as const,
              gridIndex: 1,
              data: lane.map(kind => EVENT_NAMES[kind]),
              inverse: true,
              axisTick: { show: false },
              axisLine: { show: false },
              axisLabel: { color: theme.textSecondary, fontSize: 10 },
              splitLine: {
                show: true,
                lineStyle: { color: theme.grid, type: "dotted" as const },
              },
            },
          ]
        : []),
      {
        type: "value",
        gridIndex: volumeGrid,
        splitNumber: 2,
        axisLabel: {
          color: theme.textSecondary,
          fontSize: 10,
          formatter: (value: number) => (value ? formatVolume(value) : ""),
        },
        splitLine: { show: false },
      },
    ],
    tooltip: {
      trigger: "axis",
      confine: true,
      backgroundColor: theme.surface,
      borderColor: theme.grid,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: theme.text, fontSize: 12 },
      axisPointer: { type: "line" },
      formatter: (raw: unknown) => {
        const params = (Array.isArray(raw) ? raw : [raw]) as TooltipParam[];
        // By the hovered date, not a param's dataIndex: over the lane the
        // first param is a marker's, whose index counts markers, not bars.
        const index = barIndex.get(String(params[0]?.axisValue ?? ""));
        const bar = index === undefined ? undefined : bars[index];
        if (index === undefined || !bar) return "";
        const before =
          index > 0 ? bars[index - 1].close : (series.previous_close ?? null);
        const muted = (text: string) =>
          `<span style="color:${theme.textSecondary}">${text}</span>`;
        const row = (name: string, value: string) =>
          `<div style="display:flex;justify-content:space-between;gap:16px">${muted(name)}<strong>${value}</strong></div>`;
        const rows =
          form === "candles"
            ? [
                row("Open", price(bar.open)),
                row("High", price(bar.high)),
                row("Low", price(bar.low)),
                row("Close", price(bar.close)),
              ]
            : [row("Close", price(bar.close))];
        if (before && !(series.adjustment === "none" && splitBars.has(index))) {
          const change = bar.close - before;
          rows.push(
            row(
              "Change",
              formatChange(change, (change / before) * 100, currency)
            )
          );
        }
        rows.push(row("Volume", formatVolume(bar.volume)));
        const marked = placed[index]
          .map(e => {
            const key = `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${kindColor(theme, e.kind)};margin-right:6px"></span>`;
            return `<div style="margin-top:2px">${key}${escapeHtml(e.label)}${muted(` · ${escapeHtml(e.date)}`)}</div>`;
          })
          .join("");
        const hint = placed[index].some(e => e.url)
          ? `<div style="margin-top:4px;font-size:11px">${muted("Click a marker for its document")}</div>`
          : "";
        return `<div style="margin-bottom:4px">${muted(escapeHtml(barLabel(bar.date, series.interval)))}</div>${rows.join("")}${marked ? `<div style="margin-top:6px">${marked}</div>` : ""}${hint}`;
      },
    },
    series: [
      priceSeries,
      ...(lane.length
        ? [
            {
              name: "Events",
              type: "scatter" as const,
              xAxisIndex: 1,
              yAxisIndex: 1,
              data: laneData,
              cursor: "pointer",
              emphasis: { scale: 1.4 },
            },
          ]
        : []),
      {
        name: "Volume",
        type: "bar" as const,
        xAxisIndex: volumeGrid,
        yAxisIndex: lane.length ? 2 : 1,
        barMaxWidth: 12,
        data: bars.map((b, i) => ({
          value: b.volume,
          itemStyle: {
            color:
              form === "candles"
                ? b.close >= (i > 0 ? bars[i - 1].close : b.open)
                  ? `${up}99`
                  : `${down}99`
                : theme.axis,
          },
        })),
        emphasis: { disabled: true },
      },
    ],
  } as EChartsOption;
  return { option, height, placed };
}
