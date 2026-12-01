import { NextResponse } from "next/server";
import { CANDLE_INTERVALS, CANDLE_SOURCE, isTradedSymbol, type CandleInterval } from "@/lib/markets";

export const dynamic = "force-dynamic";

export interface Candle {
  time: number; // unix seconds (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
}

interface Payload {
  candles: Candle[];
  source: string;
  interval: CandleInterval;
  symbol: string;
  change24hPct: number | null;
  fetchedAt: number;
}

const TTL_MS = 30_000;
const cache = new Map<string, { at: number; payload: Payload }>();

const BINANCE_HOSTS = ["https://data-api.binance.vision", "https://api.binance.com"];
const YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/GC=F";

function isInterval(s: string): s is CandleInterval {
  return (CANDLE_INTERVALS as readonly string[]).includes(s);
}

async function getJson(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; json: unknown }> {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000), ...init });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json };
}

function parseBinanceKlines(json: unknown): Candle[] {
  if (!Array.isArray(json)) return [];
  const out: Candle[] = [];
  for (const row of json) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = Math.floor(Number(row[0]) / 1000);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    if (!(time > 0) || ![open, high, low, close].every((n) => isFinite(n) && n > 0)) continue;
    out.push({ time, open, high, low, close });
  }
  return out;
}

function aggregate4h(hourly: Candle[]): Candle[] {
  const buckets = new Map<number, Candle>();
  for (const c of hourly) {
    const t = Math.floor(c.time / 14400) * 14400;
    const prev = buckets.get(t);
    if (!prev) {
      buckets.set(t, { ...c, time: t });
    } else {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

async function binanceKlines(ticker: string, interval: CandleInterval): Promise<{ candles: Candle[]; host: string }> {
  const qInt = interval === "4h" ? "1h" : interval;
  const limit = interval === "4h" ? 1000 : interval === "15m" ? 500 : 400;
  let lastErr = "Binance unavailable";
  for (const host of BINANCE_HOSTS) {
    const url = `${host}/api/v3/klines?symbol=${encodeURIComponent(ticker)}&interval=${qInt}&limit=${limit}`;
    try {
      const r = await getJson(url, { headers: { accept: "application/json" } });
      if (!r.ok) {
        lastErr = `Binance ${r.status}`;
        continue;
      }
      let candles = parseBinanceKlines(r.json);
      if (interval === "4h") candles = aggregate4h(candles);
      if (candles.length < 2) {
        lastErr = "Binance returned too few candles";
        continue;
      }
      return { candles, host };
    } catch (e) {
      lastErr = (e as Error).message || lastErr;
    }
  }
  throw new Error(lastErr);
}

async function binanceChange24h(ticker: string): Promise<number | null> {
  for (const host of BINANCE_HOSTS) {
    try {
      const r = await getJson(`${host}/api/v3/ticker/24hr?symbol=${encodeURIComponent(ticker)}`, { headers: { accept: "application/json" } });
      if (!r.ok || !r.json || typeof r.json !== "object") continue;
      const pct = Number((r.json as { priceChangePercent?: unknown }).priceChangePercent);
      if (isFinite(pct)) return pct;
    } catch {
      /* try next host */
    }
  }
  return null;
}

function yahooRange(interval: CandleInterval): { interval: string; range: string; aggregate4h: boolean } {
  if (interval === "15m") return { interval: "15m", range: "5d", aggregate4h: false };
  if (interval === "1h") return { interval: "60m", range: "1mo", aggregate4h: false };
  if (interval === "4h") return { interval: "60m", range: "3mo", aggregate4h: true };
  return { interval: "1d", range: "1y", aggregate4h: false };
}

function parseYahoo(json: unknown): Candle[] {
  const result = (json as { chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ open?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null>; close?: Array<number | null> }> } }> } })?.chart?.result?.[0];
  const ts = result?.timestamp;
  const q = result?.indicators?.quote?.[0];
  if (!ts || !q) return [];
  const out: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const time = Number(ts[i]);
    const open = Number(q.open?.[i]);
    const high = Number(q.high?.[i]);
    const low = Number(q.low?.[i]);
    const close = Number(q.close?.[i]);
    if (!(time > 0) || ![open, high, low, close].every((n) => isFinite(n) && n > 0)) continue;
    out.push({ time, open, high, low, close });
  }
  return out;
}

function changeFromCandles(candles: Candle[], nowSec: number): number | null {
  if (candles.length < 2) return null;
  const last = candles[candles.length - 1].close;
  const cutoff = nowSec - 24 * 3600;
  let prev = candles[0].close;
  for (const c of candles) {
    if (c.time <= cutoff) prev = c.close;
    else break;
  }
  if (!(prev > 0)) return null;
  return ((last - prev) / prev) * 100;
}

async function goldCandles(interval: CandleInterval): Promise<{ candles: Candle[]; source: string; change24hPct: number | null }> {
  const y = yahooRange(interval);
  try {
    const url = `${YAHOO}?interval=${y.interval}&range=${y.range}`;
    const r = await getJson(url, { headers: { accept: "application/json", "user-agent": "FlowPlan/1.1 (community tool)" } });
    if (r.ok) {
      let candles = parseYahoo(r.json);
      if (y.aggregate4h) candles = aggregate4h(candles);
      if (candles.length >= 2) {
        return {
          candles,
          source: "COMEX gold futures (Yahoo GC=F)",
          change24hPct: changeFromCandles(candles, Math.floor(Date.now() / 1000)),
        };
      }
    }
  } catch {
    /* fall through to PAXG */
  }
  const spot = await binanceKlines("PAXGUSDT", interval);
  const change24hPct = (await binanceChange24h("PAXGUSDT")) ?? changeFromCandles(spot.candles, Math.floor(Date.now() / 1000));
  return { candles: spot.candles, source: "Binance PAXGUSDT (tokenised gold fallback)", change24hPct };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol") || "BTC/USD";
  const intervalRaw = url.searchParams.get("interval") || "1h";
  if (!isTradedSymbol(symbol)) {
    return NextResponse.json({ error: "Unknown market" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  if (!isInterval(intervalRaw)) {
    return NextResponse.json({ error: "Unsupported interval" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const interval = intervalRaw;
  const key = `${symbol}:${interval}`;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) {
    return NextResponse.json(hit.payload, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30" } });
  }
  try {
    const meta = CANDLE_SOURCE[symbol];
    let candles: Candle[];
    let source: string;
    let change24hPct: number | null;
    if (meta.kind === "gold") {
      const g = await goldCandles(interval);
      candles = g.candles;
      source = g.source;
      change24hPct = g.change24hPct;
    } else {
      const spot = await binanceKlines(meta.ticker, interval);
      candles = spot.candles;
      source = `Binance ${meta.ticker}`;
      change24hPct = (await binanceChange24h(meta.ticker)) ?? changeFromCandles(candles, Math.floor(now / 1000));
    }
    const payload: Payload = { candles, source, interval, symbol, change24hPct, fetchedAt: now };
    cache.set(key, { at: now, payload });
    return NextResponse.json(payload, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30" } });
  } catch (e) {
    if (hit) {
      return NextResponse.json({ ...hit.payload, stale: true }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: (e as Error).message || "Candles unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
