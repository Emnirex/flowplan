/**
 * Reference 5m / 1h / 24h percent changes and 24h high / low / volume from
 * Binance (crypto) and Yahoo GC=F / Binance PAXG (gold). Used by /api/prices.
 * No API keys. These are reference-venue stats, not HertzFlow liquidity or OI.
 */
import { CANDLE_SOURCE, TRADED_SYMBOLS, type TradedSymbol } from "./markets";

export interface RefChanges {
  change24hPct: number | null;
  change5mPct: number | null;
  change1hPct: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
}

export interface CandlePoint {
  time: number; // unix seconds
  close: number;
  high?: number;
  low?: number;
}

export interface RefTickerStats {
  change24hPct: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
}

const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"];
const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/GC=F";

const EMPTY: RefChanges = {
  change24hPct: null,
  change5mPct: null,
  change1hPct: null,
  high24h: null,
  low24h: null,
  volume24h: null,
};

async function getJson(url: string, init?: RequestInit): Promise<{ ok: boolean; json: unknown }> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), ...init });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, json };
}

/**
 * Percent change from the close at or before (now - windowSec) to the latest close.
 * If history is slightly shorter than the window (at least 80%), uses the oldest close.
 */
export function changeOverWindow(candles: CandlePoint[], nowSec: number, windowSec: number): number | null {
  if (candles.length < 2 || !(windowSec > 0)) return null;
  const last = candles[candles.length - 1].close;
  if (!(last > 0)) return null;
  const cutoff = nowSec - windowSec;
  let prev: number | null = null;
  for (const c of candles) {
    if (c.time <= cutoff && c.close > 0) {
      prev = c.close;
    } else if (c.time > cutoff) {
      break;
    }
  }
  if (prev == null) {
    const oldest = candles[0];
    const age = nowSec - oldest.time;
    if (age < windowSec * 0.8 || !(oldest.close > 0)) return null;
    prev = oldest.close;
  }
  return ((last - prev) / prev) * 100;
}

/**
 * High / low over a lookback window. Uses each candle's high/low when present,
 * otherwise the close. If history is a bit short (≥ 80% of the window), uses all candles.
 */
export function rangeFromCandles(
  candles: CandlePoint[],
  nowSec: number,
  windowSec = 24 * 60 * 60,
): { high: number | null; low: number | null } {
  if (!candles.length || !(windowSec > 0)) return { high: null, low: null };
  const cutoff = nowSec - windowSec;
  const age = nowSec - candles[0].time;
  const includeAll = age >= windowSec * 0.8 && age < windowSec;
  let high: number | null = null;
  let low: number | null = null;
  for (const c of candles) {
    if (!includeAll && c.time < cutoff) continue;
    const h = c.high ?? c.close;
    const l = c.low ?? c.close;
    if (!(h > 0) || !(l > 0)) continue;
    high = high == null ? h : Math.max(high, h);
    low = low == null ? l : Math.min(low, l);
  }
  return { high, low };
}

export function changesFromCandles(candles: CandlePoint[], nowSec = Math.floor(Date.now() / 1000)): RefChanges {
  const range = rangeFromCandles(candles, nowSec);
  return {
    change24hPct: changeOverWindow(candles, nowSec, 24 * 60 * 60),
    change5mPct: changeOverWindow(candles, nowSec, 5 * 60),
    change1hPct: changeOverWindow(candles, nowSec, 60 * 60),
    high24h: range.high,
    low24h: range.low,
    volume24h: null,
  };
}

function parseBinanceCloses(json: unknown): CandlePoint[] {
  if (!Array.isArray(json)) return [];
  const out: CandlePoint[] = [];
  for (const row of json) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = Math.floor(Number(row[0]) / 1000);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    if (!(time > 0) || !(close > 0)) continue;
    out.push({
      time,
      close,
      high: high > 0 ? high : undefined,
      low: low > 0 ? low : undefined,
    });
  }
  return out;
}

function parseYahooCloses(json: unknown): CandlePoint[] {
  const result = (json as { chart?: { result?: Array<{
    timestamp?: number[];
    indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }> };
  }> } })?.chart?.result?.[0];
  const ts = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  const closes = quote?.close;
  if (!ts || !closes) return [];
  const highs = quote?.high;
  const lows = quote?.low;
  const out: CandlePoint[] = [];
  for (let i = 0; i < ts.length; i++) {
    const time = Number(ts[i]);
    const close = Number(closes[i]);
    if (!(time > 0) || !(close > 0)) continue;
    const high = Number(highs?.[i]);
    const low = Number(lows?.[i]);
    out.push({
      time,
      close,
      high: high > 0 ? high : undefined,
      low: low > 0 ? low : undefined,
    });
  }
  return out;
}

async function binance24hr(tickers: string[]): Promise<Map<string, RefTickerStats>> {
  const map = new Map<string, RefTickerStats>();
  if (!tickers.length) return map;
  const symbols = encodeURIComponent(JSON.stringify(tickers));
  for (const host of BINANCE_HOSTS) {
    try {
      const r = await getJson(`${host}/api/v3/ticker/24hr?symbols=${symbols}`, { headers: { accept: "application/json" } });
      if (!r.ok || !Array.isArray(r.json)) continue;
      for (const row of r.json as Array<{
        symbol?: unknown;
        priceChangePercent?: unknown;
        highPrice?: unknown;
        lowPrice?: unknown;
        quoteVolume?: unknown;
      }>) {
        const sym = String(row.symbol ?? "");
        if (!sym) continue;
        const pct = Number(row.priceChangePercent);
        const high = Number(row.highPrice);
        const low = Number(row.lowPrice);
        const vol = Number(row.quoteVolume);
        map.set(sym, {
          change24hPct: isFinite(pct) ? pct : null,
          high24h: isFinite(high) && high > 0 ? high : null,
          low24h: isFinite(low) && low > 0 ? low : null,
          volume24h: isFinite(vol) && vol > 0 ? vol : null,
        });
      }
      if (map.size) return map;
    } catch {
      /* try next host */
    }
  }
  return map;
}

async function binance1m(ticker: string, limit = 60): Promise<CandlePoint[]> {
  for (const host of BINANCE_HOSTS) {
    try {
      const r = await getJson(
        `${host}/api/v3/klines?symbol=${encodeURIComponent(ticker)}&interval=1m&limit=${limit}`,
        { headers: { accept: "application/json" } },
      );
      if (!r.ok) continue;
      const rows = parseBinanceCloses(r.json);
      if (rows.length >= 2) return rows;
    } catch {
      /* try next host */
    }
  }
  return [];
}

function mergeRange(base: RefChanges, stats?: RefTickerStats): RefChanges {
  if (!stats) return base;
  return {
    ...base,
    change24hPct: stats.change24hPct ?? base.change24hPct,
    high24h: stats.high24h ?? base.high24h,
    low24h: stats.low24h ?? base.low24h,
    volume24h: stats.volume24h ?? base.volume24h,
  };
}

async function goldChanges(): Promise<RefChanges> {
  try {
    const r = await getJson(`${YAHOO}?interval=1m&range=1d`, {
      headers: { accept: "application/json", "user-agent": "FlowPlan/1.2 (community tool)" },
    });
    if (r.ok) {
      const candles = parseYahooCloses(r.json);
      if (candles.length >= 2) {
        const fromYahoo = changesFromCandles(candles);
        if (fromYahoo.change24hPct != null && fromYahoo.high24h != null) return fromYahoo;
        const paxg24 = await binance24hr(["PAXGUSDT"]);
        return mergeRange(fromYahoo, paxg24.get("PAXGUSDT"));
      }
    }
  } catch {
    /* fall through to PAXG */
  }
  const [paxg24, paxg1m] = await Promise.all([binance24hr(["PAXGUSDT"]), binance1m("PAXGUSDT")]);
  return mergeRange(changesFromCandles(paxg1m), paxg24.get("PAXGUSDT"));
}

/** Fetch 5m / 1h / 24h changes and 24h high / low / volume for every traded market, in parallel. Failures become nulls. */
export async function fetchAllRefChanges(): Promise<Record<TradedSymbol, RefChanges>> {
  const out = Object.fromEntries(TRADED_SYMBOLS.map((s) => [s, { ...EMPTY }])) as Record<TradedSymbol, RefChanges>;
  const crypto = TRADED_SYMBOLS.filter((s) => CANDLE_SOURCE[s].kind === "binance-spot");
  const tickers = crypto.map((s) => CANDLE_SOURCE[s].ticker);

  const [batch24, klines, gold] = await Promise.all([
    binance24hr(tickers),
    Promise.all(crypto.map(async (s) => ({ symbol: s, candles: await binance1m(CANDLE_SOURCE[s].ticker) }))),
    goldChanges().catch(() => EMPTY),
  ]);

  for (const s of crypto) {
    const ticker = CANDLE_SOURCE[s].ticker;
    const row = klines.find((k) => k.symbol === s);
    const fromCandles = changesFromCandles(row?.candles ?? []);
    out[s] = mergeRange(fromCandles, batch24.get(ticker));
  }
  for (const s of TRADED_SYMBOLS) {
    if (CANDLE_SOURCE[s].kind === "gold") out[s] = gold;
  }
  return out;
}
