"use client";
import { useEffect, useRef } from "react";
import { fmtPct, fmtPrice } from "@/lib/calc";
import { TRADED_MARKETS, fmtCompact, hertzflowTradeHref, type MarketQuote } from "@/lib/markets";
import MarketIcon from "./MarketIcon";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="mkt-stat">
      <span>{label}{hint ? <i>{hint}</i> : null}</span>
      <b>{value}</b>
    </div>
  );
}

export default function MarketHeader({
  symbol, row, prices, query, setQuery, pickerOpen, setPickerOpen, onSelect, fundingLabel,
}: {
  symbol: string;
  row: MarketQuote | null;
  prices: MarketQuote[];
  query: string;
  setQuery: (q: string) => void;
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
  onSelect: (symbol: string) => void;
  fundingLabel: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pickerOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [pickerOpen, setPickerOpen]);

  const px = row?.price;
  const ch = row?.change24hPct ?? null;
  const chCls = ch == null ? "" : ch >= 0 ? "pos-t" : "neg-t";
  const filtered = prices.filter((p) => p.symbol.toLowerCase().includes(query.trim().toLowerCase()));
  const trade = hertzflowTradeHref(symbol);

  return (
    <div className="mkt-bar" aria-label="Market header">
      <div className="mkt-pick" ref={box}>
        <button
          type="button"
          className="mkt-sel"
          aria-expanded={pickerOpen}
          aria-haspopup="listbox"
          onClick={() => setPickerOpen(!pickerOpen)}
        >
          <MarketIcon symbol={symbol} size={32} />
          <div>
            <div className="mkt-sym">{symbol}</div>
            <div className="mkt-pair">USDT</div>
          </div>
          <span className="mkt-caret" aria-hidden="true">▾</span>
        </button>
        {pickerOpen && (
          <div className="dropdown mkt-drop">
            <input autoFocus placeholder="Search BTC, ETH, BNB, XAU" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search markets" />
            <ul role="listbox">
              {TRADED_MARKETS.flatMap((m, i) => {
                const p = filtered.find((r) => r.symbol === m.symbol);
                if (!p) return [];
                const prevVisible = TRADED_MARKETS.slice(0, i).some((x) => filtered.some((r) => r.symbol === x.symbol) && x.category === m.category);
                return [(
                  <li key={p.symbol}>
                    {!prevVisible && <div className="cat">{m.category}</div>}
                    <button className={p.symbol === symbol ? "sel" : ""} role="option" aria-selected={p.symbol === symbol}
                      onClick={() => { onSelect(p.symbol); setPickerOpen(false); }}>
                      <span className="mkt-opt"><MarketIcon symbol={p.symbol} size={20} />{p.symbol}</span>
                      <span className="p">{fmtPrice(p.price)}</span>
                    </button>
                  </li>
                )];
              })}
              {!filtered.length && <li className="note" style={{ padding: 8 }}>{prices.length ? "No market matches." : "Prices not loaded yet."}</li>}
            </ul>
          </div>
        )}
      </div>

      <div className="mkt-last">
        <div className={`mkt-px ${chCls}`}>{px != null ? `$${fmtPrice(px)}` : "—"}</div>
        <div className={`mkt-chg ${chCls}`}>{ch == null ? "—" : `${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%`}</div>
      </div>

      <div className="mkt-stats">
        <Stat label="24h High" hint="ref" value={row?.high24h != null ? `$${fmtPrice(row.high24h)}` : "—"} />
        <Stat label="24h Low" hint="ref" value={row?.low24h != null ? `$${fmtPrice(row.low24h)}` : "—"} />
        <Stat label="24h Volume" hint={row?.volume24h != null ? "Binance" : "ref"} value={row?.volume24h != null ? `$${fmtCompact(row.volume24h)}` : "—"} />
        <div className="mkt-stat mkt-stat-link">
          <span>Liquidity / OI</span>
          <a href={trade} {...ext}>On HertzFlow ↗</a>
        </div>
        <div className="mkt-stat">
          <span>1H Net Rate <i>your input</i></span>
          <b>{fundingLabel}</b>
        </div>
      </div>
    </div>
  );
}
