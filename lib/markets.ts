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

/** Live quote used by the ticker, planner and alerts. Change fields come from reference venues. */
export interface MarketQuote {
  symbol: string;
  price: number;
  timestamp: number; // unix seconds
  change24hPct?: number | null;
  change5mPct?: number | null;
  change1hPct?: number | null;
  /** Reference 24h high / low / quote volume (Binance or COMEX gold). Not HertzFlow liquidity. */
  high24h?: number | null;
  low24h?: number | null;
  volume24h?: number | null;
}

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

/** Reference candle venues (not the HertzFlow oracle). Used by /api/candles. */
export const CANDLE_INTERVALS = ["15m", "1h", "4h", "1d"] as const;
export type CandleInterval = (typeof CANDLE_INTERVALS)[number];

export const CANDLE_SOURCE: Record<TradedSymbol, { venue: string; ticker: string; kind: "binance-spot" | "gold" }> = {
  "BTC/USD": { venue: "Binance", ticker: "BTCUSDT", kind: "binance-spot" },
  "ETH/USD": { venue: "Binance", ticker: "ETHUSDT", kind: "binance-spot" },
  "BNB/USD": { venue: "Binance", ticker: "BNBUSDT", kind: "binance-spot" },
  "XAU/USD": { venue: "COMEX gold (Yahoo GC=F)", ticker: "GC=F", kind: "gold" },
};

export function candleSourceLabel(symbol: string): string {
  if (!isTradedSymbol(symbol)) return "Reference candles";
  const s = CANDLE_SOURCE[symbol];
  return s.kind === "gold" ? "COMEX gold futures (Yahoo GC=F)" : `Binance ${s.ticker}`;
}

/** TradingView Advanced Chart symbols (reference venues, not the HertzFlow oracle). */
export const TRADINGVIEW_SYMBOL: Record<TradedSymbol, string> = {
  "BTC/USD": "BINANCE:BTCUSDT",
  "ETH/USD": "BINANCE:ETHUSDT",
  "BNB/USD": "BINANCE:BNBUSDT",
  "XAU/USD": "OANDA:XAUUSD",
};

export function tradingViewSymbol(symbol: string): string {
  return isTradedSymbol(symbol) ? TRADINGVIEW_SYMBOL[symbol] : TRADINGVIEW_SYMBOL[DEFAULT_MARKET];
}

export function tradingViewHref(symbol: string): string {
  const tv = tradingViewSymbol(symbol).replace(":", "-");
  return `https://www.tradingview.com/symbols/${tv}/`;
}

/** Official HertzFlow trade page for a pair (credit market). */
export function hertzflowTradeHref(symbol: string): string {
  const pair = (isTradedSymbol(symbol) ? symbol : DEFAULT_MARKET).replace("/", "-");
  return `https://www.hertzflow.xyz/trade/credit:${pair}`;
}

/** Base asset label, e.g. BTC from BTC/USD. */
export function marketBase(symbol: string): string {
  return symbol.split("/")[0] ?? symbol;
}

/** Simple letter-avatar colors (not official HertzFlow icons). */
export const MARKET_AVATAR: Record<TradedSymbol, { bg: string; fg: string }> = {
  "BTC/USD": { bg: "#f7931a", fg: "#1a0e00" },
  "ETH/USD": { bg: "#627eea", fg: "#fff" },
  "BNB/USD": { bg: "#f3ba2f", fg: "#1a1400" },
  "XAU/USD": { bg: "#c9a227", fg: "#1a1400" },
};

export function marketAvatar(symbol: string): { bg: string; fg: string } {
  return isTradedSymbol(symbol) ? MARKET_AVATAR[symbol] : { bg: "#16242a", fg: "#fff" };
}

/** Compact volume / large numbers, e.g. 1.25B. */
export function fmtCompact(n: number, dp = 2): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(dp)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(dp)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${abs.toFixed(abs >= 100 ? 0 : 2)}`;
}
