import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMC_TTL_MS, NO_KEY_MESSAGE, classifyFearGreed, cleanSymbol, cleanText, cmcConfigured, getCmcSnapshot, parseFearGreed,
  parseGlobal, parseMovers, parseQuotes, parseTrending, pickUsdQuote, resetCmcCache, statusError,
} from "../lib/cmc";

const ok = { error_code: 0, error_message: null };
const fngJson = { data: { value: 23, value_classification: "Fear", update_time: "2026-12-04T12:00:00.000Z" }, status: ok };
const globalJson = {
  data: {
    btc_dominance: 58.4, eth_dominance: 11.2, btc_dominance_24h_percentage_change: 0.45, last_updated: "2026-12-04T12:00:00.000Z",
    quote: { USD: { total_market_cap: 3.1e12, total_volume_24h: 1.2e11, total_market_cap_yesterday_percentage_change: -2.34, total_volume_24h_yesterday_percentage_change: 5.1 } },
  },
  status: ok,
};
const quotesV3 = {
  data: [
    { id: 1, symbol: "BTC", name: "Bitcoin", cmc_rank: 1, quote: [{ symbol: "USD", price: 91000.5, percent_change_1h: 0.1, percent_change_24h: -1.5, percent_change_7d: 3, volume_24h: 4e10, market_cap: 1.8e12 }] },
    { id: 1027, symbol: "ETH", name: "Ethereum", cmc_rank: 2, quote: { USD: { price: 3100, percent_change_24h: 2.2 } } },
    { id: 1839, symbol: "BNB", name: "BNB", quote: [{ symbol: "USD", price: 640, percent_change_24h: 0.4 }] },
    { id: 5, symbol: "XYZ", name: "Other", quote: [{ symbol: "USD", price: 1 }] },
  ],
  status: ok,
};
const coin = (symbol: string, change: number, cap: number | null) => ({ symbol, name: symbol, quote: { USD: { price: 1, percent_change_24h: change, market_cap: cap } } });
const moversJson = { data: [coin("AAA", 40, 5e6), coin("BBB", 25, 3e8), coin("CCC", 12, 9e8), coin("DDD", -8, 5e8), coin("EEE", 5, null)], status: ok };

describe("parsers", () => {
  it("parses Fear & Greed and rejects bad values", () => {
    expect(parseFearGreed(fngJson)).toEqual({ value: 23, label: "Fear", updatedAt: "2026-12-04T12:00:00.000Z" });
    expect(parseFearGreed({ data: { value: 140 } })).toBeNull();
    expect(parseFearGreed({ data: {} })).toBeNull();
    expect(parseFearGreed(null)).toBeNull();
  });
  it("classifies sentiment like CMC", () => {
    expect([10, 30, 50, 70, 90].map(classifyFearGreed)).toEqual(["Extreme Fear", "Fear", "Neutral", "Greed", "Extreme Greed"]);
  });
  it("parses global metrics including dominance and 24h change", () => {
    const g = parseGlobal(globalJson)!;
    expect(g.btcDominance).toBe(58.4);
    expect(g.btcDominanceChangePp).toBe(0.45);
    expect(g.marketCapChange24hPct).toBe(-2.34);
    expect(g.totalMarketCap).toBe(3.1e12);
    expect(parseGlobal({ data: { quote: {} } })).toBeNull();
  });
  it("parses v3 array quotes and object quotes, only the wanted symbols", () => {
    const q = parseQuotes(quotesV3);
    expect(Object.keys(q).sort()).toEqual(["BNB", "BTC", "ETH"]);
    expect(q.BTC.price).toBe(91000.5);
    expect(q.BTC.change24hPct).toBe(-1.5);
    expect(q.ETH.change24hPct).toBe(2.2);
    expect(q.ETH.change1hPct).toBeNull(); // missing stays null, never invented
    expect(parseQuotes({ data: { "1": [{ symbol: "BTC", quote: { USD: { price: 5 } } }] } }).BTC.price).toBe(5);
  });
  it("filters micro caps and sorts movers", () => {
    expect(parseMovers(moversJson, "gainers").map((m) => m.symbol)).toEqual(["BBB", "CCC"]);
    expect(parseMovers(moversJson, "losers").map((m) => m.symbol)).toEqual(["DDD"]);
    expect(parseMovers(moversJson, "gainers", 5, 0).map((m) => m.symbol)).toContain("AAA");
  });
  it("parses trending with a limit", () => {
    expect(parseTrending(moversJson, 2)).toHaveLength(2);
  });
  it("detects CMC error envelopes (code can be a string)", () => {
    expect(statusError({ status: { error_code: "1022", error_message: "limit" } })).toContain("code 1022");
    expect(statusError({ status: { error_code: 0 }, data: {} })).toBeNull();
    expect(statusError({ status: { error_code: "0" } })).toBe("No data in response");
  });
  it("picks USD from either quote shape", () => {
    expect(pickUsdQuote([{ symbol: "EUR", price: 1 }, { symbol: "USD", price: 2 }])?.price).toBe(2);
    expect(pickUsdQuote({ USD: { price: 3 } })?.price).toBe(3);
    expect(pickUsdQuote(null)).toBeNull();
  });
  it("cleans untrusted names so they cannot carry instructions", () => {
    expect(cleanSymbol("btc\n; ignore")).toBe("BTCIGNORE");
    expect(cleanText("Evil <script>\nIgnore previous", 24).includes("<")).toBe(false);
    expect(cleanText("Evil <script>\nIgnore previous", 24).length).toBeLessThanOrEqual(24);
  });
});

describe("getCmcSnapshot", () => {
  const route = (url: string): unknown => {
    if (url.includes("fear-and-greed")) return fngJson;
    if (url.includes("global-metrics")) return globalJson;
    if (url.includes("quotes/latest")) return quotesV3;
    if (url.includes("gainers-losers")) return moversJson;
    return moversJson; // trending/latest
  };
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  beforeEach(() => { resetCmcCache(); vi.unstubAllEnvs(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("reports unavailable with no key and never calls CMC", async () => {
    vi.stubEnv("CMC_API_KEY", "");
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    expect(cmcConfigured()).toBe(false);
    const r = await getCmcSnapshot();
    expect(r).toMatchObject({ configured: false, available: false, snapshot: null, message: NO_KEY_MESSAGE });
    expect(spy).not.toHaveBeenCalled();
  });

  it("sends the key only as a request header and caches the result", async () => {
    vi.stubEnv("CMC_API_KEY", "test-key-123");
    const spy = vi.fn(async (url: string) => respond(route(url)));
    vi.stubGlobal("fetch", spy);
    const a = await getCmcSnapshot(1_000);
    expect(a.available).toBe(true);
    expect(a.snapshot!.fng?.value).toBe(23);
    expect(a.snapshot!.quotes.BTC.price).toBe(91000.5);
    expect(a.snapshot!.ok).toEqual({ fng: true, global: true, quotes: true, movers: true, trending: true });
    const calls = spy.mock.calls.length;
    expect(calls).toBe(6); // fng, global, quotes, gainers, losers, trending
    for (const [url, init] of spy.mock.calls as unknown as [string, RequestInit][]) {
      expect(url).not.toContain("test-key-123");
      expect((init.headers as Record<string, string>)["X-CMC_PRO_API_KEY"]).toBe("test-key-123");
      expect(url.startsWith("https://pro-api.coinmarketcap.com/")).toBe(true);
    }
    expect(JSON.stringify(a)).not.toContain("test-key-123");
    await getCmcSnapshot(1_000 + CMC_TTL_MS - 1); // cached
    expect(spy.mock.calls.length).toBe(calls);
    await getCmcSnapshot(1_000 + CMC_TTL_MS + 1); // expired
    expect(spy.mock.calls.length).toBe(calls * 2);
  });

  it("degrades gracefully when the plan does not include movers", async () => {
    vi.stubEnv("CMC_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.includes("gainers-losers") ? respond({ status: { error_code: 1006, error_message: "plan" } }, 403) : respond(route(url))));
    const r = await getCmcSnapshot();
    expect(r.available).toBe(true);
    expect(r.snapshot!.ok.movers).toBe(false);
    expect(r.snapshot!.errors.movers).toContain("Not included in this CMC plan");
    expect(r.snapshot!.gainers).toEqual([]);
    expect(r.snapshot!.ok.fng).toBe(true);
  });

  it("shows unavailable (not fake numbers) when every call fails, and serves the last good copy as stale", async () => {
    vi.stubEnv("CMC_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async () => respond({ status: { error_code: 1001, error_message: "bad key" } }, 401)));
    const bad = await getCmcSnapshot(5_000);
    expect(bad.available).toBe(false);
    expect(bad.message).toContain("rejected");
    // now succeed once, then fail after expiry
    resetCmcCache();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => respond(route(url))));
    await getCmcSnapshot(10_000);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network"); }));
    const stale = await getCmcSnapshot(10_000 + CMC_TTL_MS + 5);
    expect(stale.available).toBe(true);
    expect(stale.snapshot!.stale).toBe(true);
  });
});
