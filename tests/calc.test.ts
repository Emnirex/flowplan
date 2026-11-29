import { describe, expect, it } from "vitest";
import {
  DEFAULT_INPUTS, Inputs, RULES, approxLiqDistancePct, approxLiqPrice, compare, computeMode, keepFraction,
  movePctToPrice, targetToMovePct, tierIndexForRoi, resolveExit,
} from "../lib/calc";
import { DEFAULT_MARKET, TRADED_SYMBOLS, filterTradedPrices } from "../lib/markets";

const r2 = (n: number) => Math.round(n * 100) / 100;
const mk = (o: Partial<Inputs> = {}): Inputs => ({ ...DEFAULT_INPUTS, ...o });

describe("profit-share tiers (docs table)", () => {
  it.each([
    [0.0001, 0.2], [0.5, 0.2], [1, 0.2], [3, 0.35], [5, 0.5], [52.5, 0.65], [100, 0.8],
    [150, 0.8], [500, 0.8], [1500, 0.85], [2500, 0.9], [2500.01, 0.9], [10000, 0.9],
  ])("ROI %s%% keeps %s", (roi, keep) => {
    expect(keepFraction(roi)).toBeCloseTo(keep, 6);
  });
  it("is continuous at every boundary", () => {
    for (const b of [1, 5, 100, 500, 2500]) {
      expect(keepFraction(b - 1e-9)).toBeCloseTo(keepFraction(b + 1e-9), 6);
    }
  });
  it("tier index boundaries belong to the lower tier", () => {
    expect(tierIndexForRoi(1)).toBe(0);
    expect(tierIndexForRoi(1.0001)).toBe(1);
    expect(tierIndexForRoi(5)).toBe(1);
    expect(tierIndexForRoi(100)).toBe(2);
    expect(tierIndexForRoi(500)).toBe(3);
    expect(tierIndexForRoi(2500)).toBe(4);
    expect(tierIndexForRoi(2501)).toBe(5);
    expect(tierIndexForRoi(-10)).toBe(0);
  });
  it("matches the docs worked example (100 USDT, +150% ROI → keep 120)", () => {
    const h = computeMode(mk({ collateral: 100, leverage: 100, movePct: 1.5, fundingRatePctPerHour: 0, tpPnlPct: null }), "hyper");
    expect(r2(h.grossPnl)).toBe(150);
    expect(r2(h.profitShare)).toBe(30);
    expect(r2(h.netPnl)).toBe(120);
  });
});

describe("mockup example: 100 USDT, 10x, +0.09%, 1h, −0.004%/h, 5 bps", () => {
  const res = compare(mk());
  it("Normal nets −0.14", () => {
    expect(r2(res.normal.size)).toBe(1000);
    expect(r2(res.normal.fees)).toBe(1);
    expect(r2(res.normal.funding)).toBe(-0.04);
    expect(r2(res.normal.grossPnl)).toBe(0.9);
    expect(r2(res.normal.netPnl)).toBe(-0.14);
  });
  it("Hyper Lev nets +0.14 (keeps 20%)", () => {
    expect(res.hyper.fees).toBe(0);
    expect(res.hyper.keepPct).toBeCloseTo(20);
    expect(r2(res.hyper.profitShare)).toBe(0.72);
    expect(r2(res.hyper.netPnl)).toBe(0.14);
  });
  it("verdict picks Hyper Lev", () => {
    expect(res.verdict.winner).toBe("hyper");
  });
  it("min size and SL band pass", () => {
    const ids = Object.fromEntries(res.hyper.checks.map((c) => [c.id, c.level]));
    expect(ids.minSize).toBe("ok");
    expect(ids.sl).toBe("ok");
    expect(ids.leverage).toBe("warn"); // 10x is outside the default Hyper Lev 85x–95x range
  });
});

describe("losses and SL", () => {
  it("Hyper Lev takes no profit share on a loss", () => {
    const h = computeMode(mk({ movePct: -2, fundingRatePctPerHour: 0 }), "hyper");
    expect(h.profitShare).toBe(0);
    expect(r2(h.netPnl)).toBe(-20);
  });
  it("SL-hit scenario: −50% PnL on 100 USDT", () => {
    const res = compare(mk());
    expect(r2(res.slMovePct!)).toBe(-5);
    expect(r2(res.slNormal!.netPnl)).toBe(-51.04);
    expect(r2(res.slHyper!.netPnl)).toBe(-50.04);
  });
  it("expected move past SL is capped at the SL", () => {
    const ex = resolveExit({ movePct: -8, leverage: 10, slPnlPct: -50, tpPnlPct: null });
    expect(ex.reason).toBe("sl");
    expect(ex.movePct).toBe(-5);
  });
  it("TP caps the move", () => {
    const ex = resolveExit({ movePct: 3, leverage: 10, slPnlPct: -50, tpPnlPct: 20 });
    expect(ex.reason).toBe("tp");
    expect(ex.movePct).toBe(2);
  });
  it("no SL and a huge loss → liquidation with 20 bps fee, capped at collateral", () => {
    const n = computeMode(mk({ slPnlPct: null, movePct: -20 }), "normal");
    expect(n.exitReason).toBe("liquidation");
    expect(r2(n.liquidationFee)).toBe(2);
    expect(n.netPnl).toBe(-100);
  });
  it("Hyper Lev without SL fails the rule check", () => {
    const h = computeMode(mk({ slPnlPct: null }), "hyper");
    expect(h.checks.find((c) => c.id === "sl")!.level).toBe("fail");
  });
  it("SL band edges: −30 and −80 pass, −29 and −81 fail", () => {
    const lvl = (sl: number) => computeMode(mk({ slPnlPct: sl }), "hyper").checks.find((c) => c.id === "sl")!.level;
    expect(lvl(-30)).toBe("ok");
    expect(lvl(-80)).toBe("ok");
    expect(lvl(-29)).toBe("fail");
    expect(lvl(-81)).toBe("fail");
  });
  it("min size fails below the setting", () => {
    const h = computeMode(mk({ collateral: 50, leverage: 10 }), "hyper");
    expect(h.checks.find((c) => c.id === "minSize")!.level).toBe("fail");
  });
});

describe("loss rebate (Normal only)", () => {
  it("offsets a loss up to collateral × factor", () => {
    const n = computeMode(mk({ movePct: -3, fundingRatePctPerHour: 0, rebateEnabled: true, rebateFactorPct: 20 }), "normal");
    // gross −30, fees −1 → −31, rebate 20 → −11
    expect(r2(n.rebate)).toBe(20);
    expect(r2(n.netPnl)).toBe(-11);
  });
  it("never turns a loss into profit", () => {
    const n = computeMode(mk({ movePct: -0.5, fundingRatePctPerHour: 0, rebateEnabled: true, rebateFactorPct: 20 }), "normal");
    expect(r2(n.netPnl)).toBe(0);
  });
  it("pays nothing on a profit, and caps factor at 20%", () => {
    const p = computeMode(mk({ movePct: 2, rebateEnabled: true }), "normal");
    expect(p.rebate).toBe(0);
    const c = computeMode(mk({ movePct: -9, fundingRatePctPerHour: 0, rebateEnabled: true, rebateFactorPct: 50, slPnlPct: null }), "normal");
    expect(r2(c.rebate)).toBe(20);
  });
  it("is never applied in Hyper Lev", () => {
    const h = computeMode(mk({ movePct: -3, rebateEnabled: true, rebateFactorPct: 20 }), "hyper");
    expect(h.rebate).toBe(0);
  });
});

describe("prices and liquidation helpers", () => {
  it("liq distance ≈ 1/leverage", () => {
    expect(approxLiqDistancePct(10)).toBe(10);
    expect(approxLiqPrice(100, 10, "long")).toBeCloseTo(90);
    expect(approxLiqPrice(100, 10, "short")).toBeCloseTo(110);
  });
  it("target price ↔ move %", () => {
    expect(targetToMovePct(100, 101, "long")).toBeCloseTo(1);
    expect(targetToMovePct(100, 99, "short")).toBeCloseTo(1);
    expect(movePctToPrice(100, 1, "short")).toBeCloseTo(99);
  });
  it("fee bps setting scales Normal fees", () => {
    expect(r2(computeMode(mk({ normalFeeBps: 4 }), "normal").fees)).toBe(0.8);
    expect(r2(computeMode(mk({ normalFeeBps: 6 }), "normal").fees)).toBe(1.2);
  });
});

describe("default leverage bounds (live 95x cap)", () => {
  it("defaults to 50x Normal, 85x–95x Hyper Lev, and a 95x slider cap", () => {
    expect(RULES.sliderMaxLeverage).toBe(95);
    expect(DEFAULT_INPUTS.normalMaxLeverage).toBe(50);
    expect(DEFAULT_INPUTS.hyperMinLeverage).toBe(85);
    expect(DEFAULT_INPUTS.hyperMaxLeverage).toBe(95);
  });
  it("50x is OK in Normal; 51x warns", () => {
    expect(computeMode(mk({ leverage: 50 }), "normal").checks.find((c) => c.id === "leverage")!.level).toBe("ok");
    expect(computeMode(mk({ leverage: 51 }), "normal").checks.find((c) => c.id === "leverage")!.level).toBe("warn");
  });
  it("95x is in the Hyper Lev range; 84x and 96x warn", () => {
    const lvl = (lev: number) => computeMode(mk({ leverage: lev }), "hyper").checks.find((c) => c.id === "leverage")!.level;
    expect(lvl(85)).toBe("ok");
    expect(lvl(95)).toBe("ok");
    expect(lvl(84)).toBe("warn");
    expect(lvl(96)).toBe("warn");
    expect(lvl(200)).toBe("warn");
  });
});

describe("traded markets list", () => {
  it("is BTC, ETH, BNB and XAU, defaulting to BTC/USD", () => {
    expect(TRADED_SYMBOLS).toEqual(["BTC/USD", "ETH/USD", "BNB/USD", "XAU/USD"]);
    expect(DEFAULT_MARKET).toBe("BTC/USD");
  });
  it("keeps only listed pairs, in list order", () => {
    const rows = [
      { symbol: "XAU/USD", price: 1 },
      { symbol: "EUR/USD", price: 2 },
      { symbol: "BTC/USD", price: 3 },
      { symbol: "ETH/USD", price: 4 },
    ];
    expect(filterTradedPrices(rows).map((r) => r.symbol)).toEqual(["BTC/USD", "ETH/USD", "XAU/USD"]);
  });
});
