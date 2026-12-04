/**
 * CoinMarketCap data layer for the Hertz AI market agent.
 * SERVER ONLY: reads CMC_API_KEY from the environment and never exposes it.
 * Parsers are pure and unit-tested; nothing here invents numbers (a missing value stays null).
 */

export const CMC_BASE = "https://pro-api.coinmarketcap.com";
export const CMC_TTL_MS = 180_000; // 3 min: friendly to the free Basic plan (15,000 credits/month)
export const CMC_TIMEOUT_MS = 8_000;

/** CMC ids for the crypto pairs FlowPlan plans. XAU/USD has no CMC crypto quote. */
export const CMC_IDS: Record<string, { id: number; symbol: string }> = {
  "BTC/USD": { id: 1, symbol: "BTC" },
  "ETH/USD": { id: 1027, symbol: "ETH" },
  "BNB/USD": { id: 1839, symbol: "BNB" },
};

export type PartKey = "fng" | "global" | "quotes" | "movers" | "trending";
export const PART_LABEL: Record<PartKey, string> = {
  fng: "Fear & Greed",
  global: "Global metrics",
  quotes: "BTC / ETH / BNB quotes",
  movers: "Top gainers & losers (24h)",
  trending: "Trending (CMC search volume)",
};
export const PART_ENDPOINT: Record<PartKey, string> = {
  fng: "/v3/fear-and-greed/latest",
  global: "/v1/global-metrics/quotes/latest",
  quotes: "/v3/cryptocurrency/quotes/latest",
  movers: "/v1/cryptocurrency/trending/gainers-losers",
  trending: "/v1/cryptocurrency/trending/latest",
};

export interface FearGreed { value: number; label: string; updatedAt: string | null }
export interface GlobalMetrics {
  totalMarketCap: number | null;
  totalVolume24h: number | null;
  marketCapChange24hPct: number | null;
  volumeChange24hPct: number | null;
  btcDominance: number | null;
  btcDominanceChangePp: number | null;
  ethDominance: number | null;
  updatedAt: string | null;
}
export interface CoinQuote {
  symbol: string;
  name: string;
  price: number | null;
  change1hPct: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  volume24h: number | null;
  marketCap: number | null;
  rank: number | null;
}
export interface Mover { symbol: string; name: string; price: number | null; change24hPct: number | null; marketCap: number | null }

export interface CmcSnapshot {
  fetchedAt: number; // ms
  stale?: boolean;
  fng: FearGreed | null;
  global: GlobalMetrics | null;
  quotes: Record<string, CoinQuote>; // keyed by symbol: BTC / ETH / BNB
  gainers: Mover[];
  losers: Mover[];
  trending: Mover[];
  /** Which parts loaded, and a short reason for each that did not. Never contains the key. */
  ok: Record<PartKey, boolean>;
  errors: Partial<Record<PartKey, string>>;
}

export interface CmcResult {
  configured: boolean;
  /** true when at least one part loaded */
  available: boolean;
  snapshot: CmcSnapshot | null;
  message: string | null;
}

/* ---------------- tiny helpers ---------------- */

export function cmcKey(): string | null {
  const k = process.env.CMC_API_KEY?.trim();
  return k ? k : null;
}
export function cmcConfigured(): boolean {
  return cmcKey() !== null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export function numOrNull(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && isFinite(n) ? n : null;
}
/** Untrusted text from the API (coin names) becomes prompt/UI text, so keep it short and plain. */
export function cleanText(v: unknown, max = 24): string {
  if (typeof v !== "string") return "";
  return v.replace(/[^\p{L}\p{N} .$&+_-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
}
export function cleanSymbol(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/[^A-Za-z0-9$._-]/g, "").slice(0, 12).toUpperCase();
}

/** CMC wraps every reply in { data, status: { error_code, error_message } }. error_code can be 0, "0", 1022 ... */
export function statusError(json: unknown): string | null {
  if (!isObj(json)) return "Unexpected response";
  const st = json.status;
  if (isObj(st)) {
    const code = Number(st.error_code);
    if (isFinite(code) && code !== 0) {
      const msg = typeof st.error_message === "string" && st.error_message ? st.error_message : "CMC returned an error";
      return `${msg.slice(0, 140)} (code ${code})`;
    }
  }
  return json.data == null ? "No data in response" : null;
}

/** Pick the USD quote from either a v1/v2 object map ({ USD: {...} }) or a v3 array of quote objects. */
export function pickUsdQuote(quote: unknown): Record<string, unknown> | null {
  if (Array.isArray(quote)) {
    const items = quote.filter(isObj);
    return items.find((q) => String(q.symbol ?? "").toUpperCase() === "USD") ?? items[0] ?? null;
  }
  if (isObj(quote)) {
    if (isObj(quote.USD)) return quote.USD;
    const first = Object.values(quote).find(isObj);
    return first ?? null;
  }
  return null;
}

/* ---------------- parsers (pure) ---------------- */

export function classifyFearGreed(value: number): string {
  if (value < 20) return "Extreme Fear";
  if (value < 40) return "Fear";
  if (value < 60) return "Neutral";
  if (value < 80) return "Greed";
  return "Extreme Greed";
}

export function parseFearGreed(json: unknown): FearGreed | null {
  if (!isObj(json) || !isObj(json.data)) return null;
  const d = json.data;
  const value = numOrNull(d.value);
  if (value == null || value < 0 || value > 100) return null;
  const label = typeof d.value_classification === "string" && d.value_classification.trim()
    ? cleanText(d.value_classification, 20)
    : classifyFearGreed(value);
  return { value: Math.round(value), label, updatedAt: typeof d.update_time === "string" ? d.update_time : null };
}

export function parseGlobal(json: unknown): GlobalMetrics | null {
  if (!isObj(json) || !isObj(json.data)) return null;
  const d = json.data;
  const q = pickUsdQuote(d.quote);
  const g: GlobalMetrics = {
    totalMarketCap: q ? numOrNull(q.total_market_cap) : null,
    totalVolume24h: q ? numOrNull(q.total_volume_24h) : null,
    marketCapChange24hPct: q ? numOrNull(q.total_market_cap_yesterday_percentage_change) : null,
    volumeChange24hPct: q ? numOrNull(q.total_volume_24h_yesterday_percentage_change) : null,
    btcDominance: numOrNull(d.btc_dominance),
    btcDominanceChangePp: numOrNull(d.btc_dominance_24h_percentage_change),
    ethDominance: numOrNull(d.eth_dominance),
    updatedAt: typeof d.last_updated === "string" ? d.last_updated : null,
  };
  const any = g.totalMarketCap != null || g.btcDominance != null;
  return any ? g : null;
}

/** v3 returns an array, older versions an object keyed by id or symbol. Handle all. */
function coinList(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data.filter(isObj);
  if (isObj(data)) {
    return Object.values(data).flatMap((v) => (Array.isArray(v) ? v.filter(isObj) : isObj(v) ? [v] : []));
  }
  return [];
}

function toCoin(c: Record<string, unknown>): CoinQuote | null {
  const symbol = cleanSymbol(c.symbol);
  if (!symbol) return null;
  const q = pickUsdQuote(c.quote);
  return {
    symbol,
    name: cleanText(c.name),
    price: q ? numOrNull(q.price) : null,
    change1hPct: q ? numOrNull(q.percent_change_1h) : null,
    change24hPct: q ? numOrNull(q.percent_change_24h) : null,
    change7dPct: q ? numOrNull(q.percent_change_7d) : null,
    volume24h: q ? numOrNull(q.volume_24h) : null,
    marketCap: q ? numOrNull(q.market_cap) : null,
    rank: numOrNull(c.cmc_rank),
  };
}

export function parseQuotes(json: unknown, wanted: string[] = ["BTC", "ETH", "BNB"]): Record<string, CoinQuote> {
  const out: Record<string, CoinQuote> = {};
  if (!isObj(json)) return out;
  for (const c of coinList(json.data)) {
    const coin = toCoin(c);
    if (coin && wanted.includes(coin.symbol) && coin.price != null && !out[coin.symbol]) out[coin.symbol] = coin;
  }
  return out;
}

/** minCap hides micro-cap noise. Coins with no market cap in the reply are dropped when minCap > 0. */
export function parseMovers(json: unknown, direction: "gainers" | "losers", limit = 5, minCap = 20_000_000): Mover[] {
  if (!isObj(json)) return [];
  const rows: Mover[] = [];
  for (const c of coinList(json.data)) {
    const coin = toCoin(c);
    if (!coin || coin.change24hPct == null) continue;
    if (minCap > 0 && (coin.marketCap == null || coin.marketCap < minCap)) continue;
    rows.push({ symbol: coin.symbol, name: coin.name, price: coin.price, change24hPct: coin.change24hPct, marketCap: coin.marketCap });
  }
  rows.sort((a, b) => (direction === "gainers" ? b.change24hPct! - a.change24hPct! : a.change24hPct! - b.change24hPct!));
  return rows.filter((r) => (direction === "gainers" ? r.change24hPct! > 0 : r.change24hPct! < 0)).slice(0, limit);
}

export function parseTrending(json: unknown, limit = 6): Mover[] {
  if (!isObj(json)) return [];
  const rows: Mover[] = [];
  for (const c of coinList(json.data)) {
    const coin = toCoin(c);
    if (!coin) continue;
    rows.push({ symbol: coin.symbol, name: coin.name, price: coin.price, change24hPct: coin.change24hPct, marketCap: coin.marketCap });
    if (rows.length >= limit) break;
  }
  return rows;
}

/* ---------------- fetching (server) ---------------- */

async function cmcGet(path: string, params: Record<string, string>, key: string): Promise<unknown> {
  const url = `${CMC_BASE}${path}?${new URLSearchParams(params).toString()}`;
  const res = await fetch(url, {
    headers: { "X-CMC_PRO_API_KEY": key, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(CMC_TIMEOUT_MS),
  });
  let json: unknown = null;
  try { json = await res.json(); } catch { /* non-JSON error body */ }
  const err = statusError(json);
  if (!res.ok || err) {
    const msg = err ?? `HTTP ${res.status}`;
    // Endpoints outside the key's plan come back as 403 (or a CMC plan error code).
    if (res.status === 401) throw new Error("CMC rejected the API key (401)");
    if (res.status === 403) throw new Error(`Not included in this CMC plan (${msg})`);
    if (res.status === 429) throw new Error("CMC rate limit reached (429)");
    throw new Error(msg);
  }
  return json;
}

export async function loadSnapshotFromApi(key: string): Promise<CmcSnapshot> {
  const jobs: Record<PartKey, Promise<unknown>> = {
    fng: cmcGet("/v3/fear-and-greed/latest", {}, key),
    global: cmcGet("/v1/global-metrics/quotes/latest", { convert: "USD" }, key),
    quotes: cmcGet("/v3/cryptocurrency/quotes/latest", { id: Object.values(CMC_IDS).map((c) => c.id).join(","), convert: "USD" }, key),
    movers: Promise.all([
      cmcGet("/v1/cryptocurrency/trending/gainers-losers", { time_period: "24h", limit: "100", sort_dir: "desc", convert: "USD" }, key),
      cmcGet("/v1/cryptocurrency/trending/gainers-losers", { time_period: "24h", limit: "100", sort_dir: "asc", convert: "USD" }, key),
    ]),
    trending: cmcGet("/v1/cryptocurrency/trending/latest", { limit: "10", time_period: "24h", convert: "USD" }, key),
  };
  const keys = Object.keys(jobs) as PartKey[];
  const settled = await Promise.allSettled(keys.map((k) => jobs[k]));
  const snap: CmcSnapshot = {
    fetchedAt: Date.now(), fng: null, global: null, quotes: {}, gainers: [], losers: [], trending: [],
    ok: { fng: false, global: false, quotes: false, movers: false, trending: false }, errors: {},
  };
  settled.forEach((r, i) => {
    const k = keys[i];
    if (r.status === "rejected") { snap.errors[k] = shortErr(r.reason); return; }
    const v = r.value;
    if (k === "fng") { snap.fng = parseFearGreed(v); snap.ok.fng = snap.fng != null; }
    else if (k === "global") { snap.global = parseGlobal(v); snap.ok.global = snap.global != null; }
    else if (k === "quotes") { snap.quotes = parseQuotes(v); snap.ok.quotes = Object.keys(snap.quotes).length > 0; }
    else if (k === "movers") {
      const [up, down] = v as [unknown, unknown];
      snap.gainers = parseMovers(up, "gainers");
      snap.losers = parseMovers(down, "losers");
      snap.ok.movers = snap.gainers.length > 0 || snap.losers.length > 0;
    } else { snap.trending = parseTrending(v); snap.ok.trending = snap.trending.length > 0; }
    if (!snap.ok[k]) snap.errors[k] = "Unexpected response shape";
  });
  return snap;
}

function shortErr(e: unknown): string {
  const m = e instanceof Error ? e.message : "Request failed";
  // Never let a key slip into a message, even if some upstream echoed it.
  return m.replace(/[A-Za-z0-9-]{24,}/g, "***").slice(0, 160);
}

/* Shared in-memory cache for this server instance, with in-flight de-duplication. */
let cache: { at: number; snap: CmcSnapshot } | null = null;
let inflight: Promise<CmcSnapshot> | null = null;
export function resetCmcCache(): void { cache = null; inflight = null; }

export const NO_KEY_MESSAGE = "CMC data unavailable. The site owner needs to add CMC_API_KEY in Vercel (Settings > Environment Variables) and redeploy.";
export const FAILED_MESSAGE = "CMC data unavailable right now. Try again in a minute.";

export async function getCmcSnapshot(now = Date.now()): Promise<CmcResult> {
  const key = cmcKey();
  if (!key) return { configured: false, available: false, snapshot: null, message: NO_KEY_MESSAGE };
  if (cache && now - cache.at < CMC_TTL_MS) return { configured: true, available: true, snapshot: cache.snap, message: null };
  try {
    inflight ??= loadSnapshotFromApi(key).finally(() => { inflight = null; });
    const snap = await inflight;
    const any = Object.values(snap.ok).some(Boolean);
    if (any) {
      cache = { at: now, snap };
      return { configured: true, available: true, snapshot: snap, message: null };
    }
    if (cache) return { configured: true, available: true, snapshot: { ...cache.snap, stale: true }, message: null };
    return { configured: true, available: false, snapshot: snap, message: snap.errors.fng || snap.errors.global || FAILED_MESSAGE };
  } catch {
    if (cache) return { configured: true, available: true, snapshot: { ...cache.snap, stale: true }, message: null };
    return { configured: true, available: false, snapshot: null, message: FAILED_MESSAGE };
  }
}
