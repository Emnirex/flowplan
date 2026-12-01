"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { fmtPct } from "@/lib/calc";
import { tradingViewSymbol, type CandleInterval } from "@/lib/markets";
import PriceChart, { PlanLevelsLegend, type Candle, type ChartLevels } from "./PriceChart";
import TradingViewChart from "./TradingViewChart";

type Mode = "pro" | "levels";

function fsElement(): Element | null {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  return document.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

function requestFs(el: HTMLElement): Promise<void> {
  const anyEl = el as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  const req = el.requestFullscreen?.bind(el) ?? anyEl.webkitRequestFullscreen?.bind(el);
  if (!req) return Promise.reject(new Error("Fullscreen API not available"));
  return Promise.resolve(req());
}

function exitFs(): Promise<void> {
  const d = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
  const ext = document.exitFullscreen?.bind(document) ?? d.webkitExitFullscreen?.bind(document);
  if (!ext) return Promise.resolve();
  return Promise.resolve(ext());
}

function useChartFullscreen(ref: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);
  const [css, setCss] = useState(false);

  const close = useCallback(async () => {
    if (fsElement()) {
      try { await exitFs(); } catch { /* ignore */ }
    }
    setCss(false);
    setOpen(false);
    document.body.classList.remove("chart-fs");
  }, []);

  const openFs = useCallback(async () => {
    const el = ref.current;
    if (!el) return;
    try {
      await requestFs(el);
      setCss(false);
      setOpen(true);
    } catch {
      setCss(true);
      setOpen(true);
      document.body.classList.add("chart-fs");
    }
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    window.setTimeout(() => window.dispatchEvent(new Event("resize")), 150);
  }, [ref]);

  useEffect(() => {
    const sync = () => {
      const native = !!fsElement();
      if (native) {
        setOpen(true);
        setCss(false);
        document.body.classList.remove("chart-fs");
      } else if (!css) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) void close();
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, css, close]);

  useEffect(() => () => document.body.classList.remove("chart-fs"), []);

  return { open, css, toggle: () => (open ? close() : openFs()), close };
}

export default function ChartSection({
  symbol, interval, onInterval, candles, source, change24hPct, loading, error, levels, stale,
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
}) {
  const [mode, setMode] = useState<Mode>("pro");
  const box = useRef<HTMLElement>(null);
  const fs = useChartFullscreen(box);
  const ch = change24hPct;
  const chCls = ch == null ? "" : ch >= 0 ? "pos-t" : "neg-t";
  const tv = tradingViewSymbol(symbol);

  return (
    <section
      ref={box}
      className={`panel chart-panel ${fs.css ? "is-fs-css" : ""} ${fs.open ? "is-fs" : ""}`}
      aria-label={`${symbol} price chart`}
    >
      <div className="chart-toolbar">
        <div className="chart-title">
          <div className="kicker">Price chart <span>{symbol}</span></div>
          <div className="chart-sub">
            {ch != null && <b className={chCls}>{fmtPct(ch, 2)} 24h</b>}
            {mode === "pro" ? (
              <span>TradingView · {tv.replace(":", " ")} · not the HertzFlow oracle</span>
            ) : (
              <span>{source ? `Reference: ${source}` : "Reference candles"} · not the HertzFlow oracle</span>
            )}
            {stale && mode === "levels" && <span className="neg-t">stale</span>}
          </div>
        </div>
        <div className="chart-tools">
          <div className="seg chart-mode" role="tablist" aria-label="Chart type">
            <button type="button" role="tab" className={mode === "pro" ? "on" : ""} aria-selected={mode === "pro"} onClick={() => setMode("pro")}>
              <span className="mode-full">Pro chart (TradingView)</span>
              <span className="mode-short">Pro chart</span>
            </button>
            <button type="button" role="tab" className={mode === "levels" ? "on" : ""} aria-selected={mode === "levels"} onClick={() => setMode("levels")}>
              <span className="mode-full">My plan levels</span>
              <span className="mode-short">Plan levels</span>
            </button>
          </div>
          <button type="button" className="small-btn chart-fs-btn" onClick={() => void fs.toggle()} aria-pressed={fs.open}>
            {fs.open ? "Exit full screen" : "Full screen"}
          </button>
        </div>
      </div>

      <PlanLevelsLegend levels={levels} showPrices />

      {mode === "pro" ? (
        <TradingViewChart symbol={symbol} expanded={fs.open} />
      ) : (
        <PriceChart
          embedded
          symbol={symbol}
          interval={interval}
          onInterval={onInterval}
          candles={candles}
          source={source}
          change24hPct={change24hPct}
          loading={loading}
          error={error}
          stale={stale}
          levels={levels}
        />
      )}

      {fs.open && (
        <button type="button" className="chart-fs-exit" onClick={() => void fs.close()}>
          Exit full screen
        </button>
      )}
    </section>
  );
}
