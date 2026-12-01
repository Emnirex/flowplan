import { NextResponse } from "next/server";
import { filterTradedPrices, type MarketQuote } from "@/lib/markets";
import { fetchAllRefChanges } from "@/lib/refQuotes";

// Public HertzFlow Oracle API (no auth). Docs: https://hertzflow.gitbook.io/hertzflow-docs/tech-docs/api
// Response shape: { data: { prices: [{ symbol, bsc_token_addr, price: "string", timestamp: unixSeconds }] } }
// The feed lists many symbols; we keep only the pairs HertzFlow currently trades (see lib/markets.ts).
// 5m / 1h / 24h percent changes and 24h high / low / volume are reference values (Binance / Yahoo gold), not the oracle.
// Volume is Binance quote volume (USDT) for crypto; gold volume may be missing. Not HertzFlow liquidity or open interest.
const ORACLE_URL = "https://oracle-aggregator.hertzflow.xyz/api/v1/latestPrice?get_all=true";
const TTL_MS = 10_000;

export const dynamic = "force-dynamic";

export type PriceRow = MarketQuote;
interface Payload {
  prices: PriceRow[];
  fetchedAt: number; // ms
  source: string;
}

let cache: { at: number; payload: Payload } | null = null;

async function load(): Promise<Payload> {
  const res = await fetch(ORACLE_URL, { cache: "no-store", headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Oracle responded ${res.status}`);
  const json = (await res.json()) as { data?: { prices?: Array<{ symbol?: unknown; price?: unknown; timestamp?: unknown }> } };
  const rows = json?.data?.prices;
  if (!Array.isArray(rows)) throw new Error("Unexpected oracle response shape");
  const prices: PriceRow[] = filterTradedPrices(
    rows
      .map((r) => ({ symbol: String(r.symbol ?? ""), price: Number(r.price), timestamp: Number(r.timestamp) }))
      .filter((r) => r.symbol && isFinite(r.price) && r.price > 0),
  );
  try {
    const changes = await fetchAllRefChanges();
    for (const p of prices) {
      const c = changes[p.symbol as keyof typeof changes];
      if (!c) continue;
      p.change24hPct = c.change24hPct;
      p.change5mPct = c.change5mPct;
      p.change1hPct = c.change1hPct;
      p.high24h = c.high24h;
      p.low24h = c.low24h;
      p.volume24h = c.volume24h;
    }
  } catch {
    /* ticker still works with oracle prices alone */
  }
  return { prices, fetchedAt: Date.now(), source: "HertzFlow Oracle" };
}

export async function GET() {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) {
    return NextResponse.json(cache.payload, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } });
  }
  try {
    const payload = await load();
    cache = { at: now, payload };
    return NextResponse.json(payload, { headers: { "Cache-Control": "public, s-maxage=10, stale-while-revalidate=20" } });
  } catch (e) {
    if (cache) {
      // Serve the last good snapshot, flagged as stale.
      return NextResponse.json({ ...cache.payload, stale: true }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: (e as Error).message || "Oracle unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
