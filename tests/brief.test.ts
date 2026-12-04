import { describe, expect, it } from "vitest";
import type { AiPlanContext } from "../lib/ai";
import { AGENT_RULES, ATTRIBUTION, buildBrief, checksForPrompt, dataUsedLine, fPct, fUsd, formatSnapshotForPrompt, ruleAnswer } from "../lib/brief";
import type { CmcSnapshot } from "../lib/cmc";
import { buildSystemPrompt } from "../lib/ai";

const plan = (o: Partial<AiPlanContext> = {}): AiPlanContext => ({
  symbol: "BTC/USD", side: "long", leverage: 10, collateral: 100, entry: 90000, movePct: 2, slPnlPct: -30, tpPnlPct: 40,
  slPrice: 88000, tpPrice: 92000, liqPrice: 81000, targetPrice: 91800, size: 1000, riskReward: 1.5, normalNet: 10, hyperNet: 12, ...o,
});

const snap = (o: Partial<CmcSnapshot> = {}): CmcSnapshot => ({
  fetchedAt: Date.UTC(2026, 11, 4, 12, 0, 0),
  fng: { value: 50, label: "Neutral", updatedAt: null },
  global: { totalMarketCap: 3e12, totalVolume24h: 1e11, marketCapChange24hPct: 0.5, volumeChange24hPct: null, btcDominance: 58, btcDominanceChangePp: 0, ethDominance: 11, updatedAt: null },
  quotes: { BTC: { symbol: "BTC", name: "Bitcoin", price: 90000, change1hPct: 0.1, change24hPct: 1, change7dPct: 2, volume24h: 4e10, marketCap: 1.8e12, rank: 1 } },
  gainers: [{ symbol: "AAA", name: "A", price: 1, change24hPct: 30, marketCap: 1e9 }],
  losers: [],
  trending: [],
  ok: { fng: true, global: true, quotes: true, movers: true, trending: false },
  errors: { trending: "Unexpected response shape" },
  ...o,
});

describe("buildBrief", () => {
  it("returns null with no usable data", () => {
    expect(buildBrief(null, plan())).toBeNull();
    expect(buildBrief(snap({ ok: { fng: false, global: false, quotes: false, movers: false, trending: false } }), plan())).toBeNull();
  });
  it("is calm on a quiet market", () => {
    const b = buildBrief(snap(), plan())!;
    expect(b.level).toBe("calm");
    expect(b.lines.some((l) => l.text.includes("No sentiment extreme"))).toBe(true);
  });
  it("warns about extreme greed for a long and extreme fear for a short", () => {
    const greed = buildBrief(snap({ fng: { value: 85, label: "Extreme Greed", updatedAt: null } }), plan({ side: "long" }))!;
    expect(greed.lines[0].tone).toBe("warn");
    expect(greed.lines[0].text).toContain("Your long is with the crowd");
    const fear = buildBrief(snap({ fng: { value: 12, label: "Extreme Fear", updatedAt: null } }), plan({ side: "short" }))!;
    expect(fear.lines[0].text).toContain("Your short is with the crowd");
  });
  it("flags a market-wide drop against a long", () => {
    const s = snap(); s.global!.marketCapChange24hPct = -4.5;
    const b = buildBrief(s, plan({ side: "long" }))!;
    expect(b.lines.some((l) => l.tone === "warn" && l.text.includes("against your long"))).toBe(true);
  });
  it("compares the 24h move to the liquidation distance", () => {
    const s = snap(); s.quotes.BTC.change24hPct = -6;
    const hi = buildBrief(s, plan({ leverage: 20 }))!; // liq ~5%
    expect(hi.lines.some((l) => l.text.includes("would reach it"))).toBe(true);
    const lo = buildBrief(s, plan({ leverage: 5 }))!; // liq 20%
    expect(lo.lines.some((l) => l.text.includes("would reach it"))).toBe(false);
  });
  it("warns about chasing, no stop at high leverage, and weak risk/reward", () => {
    const s = snap(); s.quotes.BTC.change24hPct = 9;
    const b = buildBrief(s, plan({ leverage: 60, slPnlPct: null, riskReward: 0.6 }))!;
    const t = b.lines.map((l) => l.text).join(" ");
    expect(t).toContain("buying after");
    expect(t).toContain("no stop loss");
    expect(t).toContain("0.60R");
    expect(b.level).toBe("caution");
  });
  it("notes rising BTC dominance for an alt long, and gold has no CMC quote", () => {
    const s = snap(); s.global!.btcDominanceChangePp = 0.8; s.quotes.ETH = { ...s.quotes.BTC, symbol: "ETH" };
    expect(buildBrief(s, plan({ symbol: "ETH/USD" }))!.lines.some((l) => l.text.includes("may lag"))).toBe(true);
    expect(buildBrief(snap(), plan({ symbol: "XAU/USD" }))!.lines.some((l) => l.text.includes("no CoinMarketCap crypto quote"))).toBe(true);
  });
});

describe("ruleAnswer (no AI key fallback)", () => {
  it("never makes up numbers when CMC is unavailable", () => {
    for (const i of ["market", "moving", "review"] as const) {
      const a = ruleAnswer(i, null, plan());
      expect(a).toContain("CMC data unavailable");
      expect(a).not.toMatch(/\d{2,}%/);
    }
  });
  it("answers from the snapshot with attribution and disclaimer", () => {
    const m = ruleAnswer("moving", snap(), plan());
    expect(m).toContain("BTC $90,000");
    expect(m).toContain("AAA +30.0%");
    expect(m).toContain(ATTRIBUTION);
    expect(m).toContain("Not financial advice");
    expect(ruleAnswer("review", snap(), plan())).toContain("long BTC/USD at 10x");
    expect(ruleAnswer("market", snap(), plan())).toContain("Fear & Greed is 50");
  });
});

describe("prompt building", () => {
  it("embeds CMC numbers and rules when data exists", () => {
    const p = formatSnapshotForPrompt(snap());
    expect(p).toContain("Fear & Greed: 50/100 (Neutral)");
    expect(p).toContain("BTC: $90,000");
    expect(p).toContain("Top gainers 24h");
    expect(p).toContain("Not available right now: Trending");
    expect(AGENT_RULES).toContain("Data from CoinMarketCap");
    const sys = buildSystemPrompt(plan(), formatSnapshotForPrompt(snap()) + "\n" + checksForPrompt(snap(), plan()));
    expect(sys).toContain("Market: BTC/USD");
    expect(sys).toContain("CMC LIVE DATA");
    expect(sys).toContain("PRE-COMPUTED CHECKS");
  });
  it("tells the model not to state market numbers when CMC is unavailable", () => {
    const p = formatSnapshotForPrompt(null, "CMC data unavailable. add key");
    expect(p).toContain("UNAVAILABLE");
    expect(p).toContain("Do not state any live prices");
    expect(checksForPrompt(null, plan())).toBe("");
  });
  it("formats helpers and data-used line", () => {
    expect(fPct(1.234)).toBe("+1.23%");
    expect(fPct(null)).toBe("n/a");
    expect(fUsd(3.1e12)).toBe("$3.10T");
    expect(dataUsedLine(snap())).toBe("Data used: Fear & Greed, Global metrics, BTC / ETH / BNB quotes, Top gainers & losers (24h)");
    expect(dataUsedLine(null)).toBe("No CMC data used");
  });
});
