"use client";
import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, ColorType, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { CANDLE_INTERVALS, type CandleInterval } from "@/lib/markets";
import { fmtPct, fmtPrice } from "@/lib/calc";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface ChartLevels {
  entry: number | null;
  tp: number | null;
  sl: number | null;
  liq: number | null;
  target: number | null;
}

const UP = "#3dd68c";
const DOWN = "#f07167";

export function PlanLevelsLegend({ levels, showPrices }: { levels: ChartLevels; showPrices?: boolean }) {
  const items: { key: keyof ChartLevels; label: string; color: string; dash?: boolean }[] = [
    { key: "entry", label: "Entry", color: "#22d3ee" },
    { key: "target", label: "Target", color: "#67e8f9", dash: true },
    { key: "tp", label: "Take profit", color: "#3dd68c" },
    { key: "sl", label: "Stop loss", color: "#f07167" },
    { key: "liq", label: "Liquidation", color: "#f5c76b", dash: true },
  ];
  return (
    <div className="chart-legend">
      {items.map((it) => {
        const px = levels[it.key];
        return (
          <span key={it.key}>
            <i className={it.dash ? "dash" : ""} style={{ background: it.color, color: it.color }} />
            {it.label}
            {showPrices && px != null && px > 0 ? <em className="legend-px">{fmtPrice(px)}</em> : null}
          </span>
        );
      })}
    </div>
  );
}


export default function PriceChart({
  symbol, interval, onInterval, candles, source, change24hPct, loading, error, levels, stale, embedded,
}: {
  symbol: string;
  interval: CandleInterval;
  onInterval: (i: CandleInterval) => void;
  candles: Candle[];
  source: string | null;
  change24hPct: number | null;
  loading: boolean;
  error: string | null;
  levels: ChartLevels;
  stale?: boolean;
  embedded?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const linesRef = useRef<IPriceLine[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8aa0a6",
        fontFamily: "IBM Plex Mono, ui-monospace, monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(34,211,238,0.06)" },
        horzLines: { color: "rgba(34,211,238,0.06)" },
      },
      crosshair: { vertLine: { color: "rgba(34,211,238,0.35)", width: 1, labelBackgroundColor: "#0ea5c4" }, horzLine: { color: "rgba(34,211,238,0.35)", width: 1, labelBackgroundColor: "#0ea5c4" } },
      rightPriceScale: { borderColor: "rgba(34,211,238,0.14)", scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderColor: "rgba(34,211,238,0.14)", timeVisible: true, secondsVisible: false },
      handleScroll: true,
      handleScale: true,
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
    });
    chartRef.current = chart;
    seriesRef.current = series;
    setReady(true);
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      linesRef.current = [];
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || !ready) return;
    if (!candles.length) {
      series.setData([]);
      return;
    }
    series.setData(candles.map((c) => ({
      time: c.time as UTCTimestamp,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    })));
    chart.timeScale().fitContent();
  }, [candles, ready]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series || !ready) return;
    for (const line of linesRef.current) series.removePriceLine(line);
    linesRef.current = [];
    const add = (price: number | null, title: string, color: string, dashed = false) => {
      if (price == null || !(price > 0)) return;
      linesRef.current.push(series.createPriceLine({
        price,
        color,
        lineWidth: 1,
        lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid,
        axisLabelVisible: true,
        title,
      }));
    };
    add(levels.entry, "Entry", "#22d3ee");
    add(levels.target, "Target", "#67e8f9", true);
    add(levels.tp, "TP", "#3dd68c");
    add(levels.sl, "SL", "#f07167");
    add(levels.liq, "Liq", "#f5c76b", true);
  }, [levels.entry, levels.target, levels.tp, levels.sl, levels.liq, ready]);

  const ch = change24hPct;
  const chCls = ch == null ? "" : ch >= 0 ? "pos-t" : "neg-t";

  const tools = (
    <div className="seg tf" role="group" aria-label="Chart timeframe">
      {CANDLE_INTERVALS.map((i) => (
        <button key={i} type="button" className={interval === i ? "on" : ""} onClick={() => onInterval(i)} aria-pressed={interval === i}>
          {i}
        </button>
      ))}
    </div>
  );

  const stage = (
    <div className="chart-stage">
      <div ref={host} className="chart-canvas" />
      {(loading && !candles.length) && <div className="chart-msg">Loading candles…</div>}
      {error && !candles.length && <div className="chart-msg err">Couldn’t load the chart ({error}). The planner still works.</div>}
    </div>
  );

  if (embedded) {
    return (
      <div className="plan-levels-chart">
        {tools}
        {stage}
      </div>
    );
  }

  return (
    <section className="panel chart-panel" aria-label={`${symbol} price chart`}>
      <div className="chart-toolbar">
        <div className="chart-title">
          <div className="kicker">Price chart <span>{symbol}</span></div>
          <div className="chart-sub">
            {ch != null && <b className={chCls}>{fmtPct(ch, 2)} 24h</b>}
            <span>{source ? `Reference: ${source}` : "Reference candles"} · not the HertzFlow oracle</span>
            {stale && <span className="neg-t">stale</span>}
          </div>
        </div>
        {tools}
      </div>
      <PlanLevelsLegend levels={levels} />
      {stage}
    </section>
  );
}
