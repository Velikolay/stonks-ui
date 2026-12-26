"use client";

import { useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import type {
  PriceEvent,
  PriceEventKind,
  PriceSeries,
} from "@/lib/services/prices";
import type { ChartTheme } from "@/components/kpis/kpi-theme";
import { priceChartOption } from "./price-chart-option";
import type { PriceForm } from "./price-model";

interface PriceChartProps {
  series: PriceSeries;
  events: PriceEvent[];
  kinds: ReadonlySet<PriceEventKind>;
  form: PriceForm;
  log: boolean;
  theme: ChartTheme;
}

export function PriceChart({
  series,
  events,
  kinds,
  form,
  log,
  theme,
}: PriceChartProps) {
  const chart = useMemo(
    () => priceChartOption({ series, events, kinds, form, log, theme }),
    [series, events, kinds, form, log, theme]
  );
  // The click handler is attached once; it reads the current markers here.
  const placed = useRef(chart.placed);
  placed.current = chart.placed;
  // One object for the chart's life: echarts-for-react disposes and builds
  // the chart again whenever `onEvents` is not the same as before.
  const onEvents = useMemo(
    () => ({
      click: (params: {
        seriesName?: string;
        data?: { value?: number[]; kind?: PriceEventKind };
      }) => {
        if (params.seriesName !== "Events" || !params.data?.value) return;
        const [index] = params.data.value;
        const url = placed.current[index]?.find(
          e => e.kind === params.data?.kind && e.url
        )?.url;
        if (url) window.open(url, "_blank", "noopener,noreferrer");
      },
    }),
    []
  );

  return (
    <ReactECharts
      option={chart.option}
      notMerge
      style={{ height: chart.height, width: "100%" }}
      opts={{ renderer: "canvas" }}
      onEvents={onEvents}
    />
  );
}
