/**
 * Markets HertzFlow currently lists on the trade panel (hertzflow.xyz/trade).
 * The Oracle feed has many more symbols; FlowPlan only plans these pairs.
 * Add a row here when HertzFlow opens a new market.
 */
export const TRADED_MARKETS = [
  { symbol: "BTC/USD", category: "Crypto" },
  { symbol: "ETH/USD", category: "Crypto" },
  { symbol: "BNB/USD", category: "Crypto" },
  { symbol: "XAU/USD", category: "Commodities" },
] as const;

export type TradedMarket = (typeof TRADED_MARKETS)[number];
export type TradedSymbol = TradedMarket["symbol"];
export type MarketCategory = TradedMarket["category"];

export const DEFAULT_MARKET: TradedSymbol = "BTC/USD";

export const TRADED_SYMBOLS: readonly TradedSymbol[] = TRADED_MARKETS.map((m) => m.symbol);

export function isTradedSymbol(symbol: string): symbol is TradedSymbol {
  return (TRADED_SYMBOLS as readonly string[]).includes(symbol);
}

/** Keep only traded pairs, in TRADED_MARKETS order (not alphabetical). */
export function filterTradedPrices<T extends { symbol: string }>(rows: T[]): T[] {
  const bySym = new Map<string, T>();
  for (const r of rows) {
    if (isTradedSymbol(r.symbol) && !bySym.has(r.symbol)) bySym.set(r.symbol, r);
  }
  const out: T[] = [];
  for (const s of TRADED_SYMBOLS) {
    const row = bySym.get(s);
    if (row) out.push(row);
  }
  return out;
}
