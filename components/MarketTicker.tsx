"use client";
import { fmtPct, fmtPrice } from "@/lib/calc";
import type { MarketQuote } from "@/lib/markets";

export default function MarketTicker({
  quotes,
  selected,
  onSelect,
  stale,
  error,
}: {
  quotes: MarketQuote[];
  selected: string;
  onSelect: (symbol: string) => void;
  stale?: boolean;
  error?: string | null;
}) {
  return (
    <div className="ticker" role="region" aria-label="Live market prices">
      <div className="ticker-track">
        {quotes.map((q) => {
          const chg = q.change24hPct;
          return (
            <button
              key={q.symbol}
              type="button"
              className={`ticker-item ${q.symbol === selected ? "on" : ""}`}
              onClick={() => onSelect(q.symbol)}
              aria-pressed={q.symbol === selected}
            >
              <span className="ticker-sym">{q.symbol}</span>
              <span className="ticker-px">{fmtPrice(q.price)}</span>
              <span className={`ticker-chg ${chg == null ? "" : chg >= 0 ? "pos-t" : "neg-t"}`}>
                {chg == null ? "—" : fmtPct(chg, 2)}
              </span>
            </button>
          );
        })}
        {!quotes.length && (
          <div className="ticker-empty">{error ? "Prices unavailable — retrying…" : "Loading live prices…"}</div>
        )}
      </div>
      <div className={`ticker-live ${stale || error ? "err" : quotes.length ? "ok" : ""}`}>
        <span className="dot" />
        {stale || error ? "Stale" : quotes.length ? "Live" : "…"}
        <small>24h · every 15s</small>
      </div>
    </div>
  );
}
