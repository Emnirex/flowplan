/**
 * Reference 5m / 1h / 24h percent changes from Binance (crypto) and
 * Yahoo GC=F / Binance PAXG (gold). Used by /api/prices. No API keys.
 */
import { CANDLE_SOURCE, TRADED_SYMBOLS, type TradedSymbol } from "./markets";

export interface RefChanges {
  change24hPct: number | null;
  change5mPct: number | null;
  change1hPct: number | null;
}

export interface CandlePoint {
  time: number; // unix seconds
  close: number;
}

const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"];
const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/GC=F";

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
  let prevTime = 0;
  for (const c of candles) {
    if (c.time <= cutoff && c.close > 0) {
      prev = c.close;
      prevTime = c.time;
    } else if (c.time > cutoff) {
      break;
    }
  }
  if (prev == null) {
    const oldest = candles[0];
    const age = nowSec - oldest.time;
    if (age < windowSec * 0.8 || !(oldest.close > 0)) return null;
    prev = oldest.close;
    prevTime = oldest.time;
  }
  if (!(prev > 0) || prevTime > cutoff && nowSec - prevTime < windowSec * 0.8) return null;
  return ((last - prev) / prev) * 100;
}

export function changesFromCandles(candles: CandlePoint[], nowSec = Math.floor(Date.now() / 1000)): RefChanges {
  return {
    change5mPct: changeOverWindow(candles, nowSec, 5 * 60),
    change1hPct: changeOverWindow(candles, nowSec, 60 * 60),
    change24hPct: changeOverWindow(candles, nowSec, 24 * 60 * 60),
  };
}

function parseBinanceCloses(json: unknown): CandlePoint[] {
  if (!Array.isArray(json)) return [];
  const out: CandlePoint[] = [];
  for (const row of json) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = Math.floor(Number(row[0]) / 1000);
    const close = Number(row[4]);
    if (!(time > 0) || !(close > 0)) continue;
    out.push({ time, close });
  }
  return out;
}

function parseYahooCloses(json: unknown): CandlePoint[] {
  const result = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } })?.chart?.result?.[0];
  const ts = result?.timestamp;
  const closes = result?.indicators?.quote?.[0]?.close;
  if (!ts || !closes) return [];
  const out: CandlePoint[] = [];
  for (let i = 0; i < ts.length; i++) {
    const time = Number(ts[i]);
    const close = Number(closes[i]);
    if (!(time > 0) || !(close > 0)) continue;
    out.push({ time, close });
  }
  return out;
}

async function binance24hr(tickers: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!tickers.length) return map;
  const symbols = encodeURIComponent(JSON.stringify(tickers));
  for (const host of BINANCE_HOSTS) {
    try {
      const r = await getJson(`${host}/api/v3/ticker/24hr?symbols=${symbols}`, { headers: { accept: "application/json" } });
      if (!r.ok || !Array.isArray(r.json)) continue;
      for (const row of r.json as Array<{ symbol?: unknown; priceChangePercent?: unknown }>) {
        const sym = String(row.symbol ?? "");
        const pct = Number(row.priceChangePercent);
        if (sym && isFinite(pct)) map.set(sym, pct);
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

async function goldChanges(): Promise<RefChanges> {
  const empty: RefChanges = { change24hPct: null, change5mPct: null, change1hPct: null };
  try {
    const r = await getJson(`${YAHOO}?interval=1m&range=1d`, {
      headers: { accept: "application/json", "user-agent": "FlowPlan/1.2 (community tool)" },
    });
    if (r.ok) {
      const candles = parseYahooCloses(r.json);
      if (candles.length >= 2) {
        const fromYahoo = changesFromCandles(candles);
        if (fromYahoo.change24hPct != null) return fromYahoo;
        const paxg24 = await binance24hr(["PAXGUSDT"]);
        return { ...fromYahoo, change24hPct: paxg24.get("PAXGUSDT") ?? fromYahoo.change24hPct };
      }
    }
  } catch {
    /* fall through to PAXG */
  }
  const [paxg24, paxg1m] = await Promise.all([binance24hr(["PAXGUSDT"]), binance1m("PAXGUSDT")]);
  const fromCandles = changesFromCandles(paxg1m);
  return {
    change24hPct: paxg24.get("PAXGUSDT") ?? fromCandles.change24hPct,
    change5mPct: fromCandles.change5mPct,
    change1hPct: fromCandles.change1hPct,
  };
}

const EMPTY: RefChanges = { change24hPct: null, change5mPct: null, change1hPct: null };

/** Fetch 5m / 1h / 24h changes for every traded market, in parallel. Failures become nulls. */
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
    out[s] = {
      change24hPct: batch24.get(ticker) ?? fromCandles.change24hPct,
      change5mPct: fromCandles.change5mPct,
      change1hPct: fromCandles.change1hPct,
    };
  }
  for (const s of TRADED_SYMBOLS) {
    if (CANDLE_SOURCE[s].kind === "gold") out[s] = gold;
  }
  return out;
}
