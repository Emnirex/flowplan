import { describe, expect, it } from "vitest";
import {
  MAX_ANALYSES, addAnalysis, buildAnalysis, defaultAnalysisTitle, fmtAnalysisTime,
  normalizeSnapshotUrl, parseAnalyses, parseAnalysis, removeAnalysis, type ChartAnalysis,
} from "../lib/analysis";
import { DEFAULT_INPUTS } from "../lib/calc";
import type { ShareablePlan } from "../lib/plan";

const plan = (patch: Partial<ShareablePlan> = {}): ShareablePlan => ({
  symbol: "BTC/USD",
  inputs: { ...DEFAULT_INPUTS, side: "long", leverage: 10 },
  moveMode: "pct",
  target: null,
  ...patch,
});

const levels = { entry: 60_000, tp: 62_500, sl: 57_800, liq: 54_000 };

describe("normalizeSnapshotUrl", () => {
  it("treats an empty string as no link", () => {
    expect(normalizeSnapshotUrl("")).toEqual({ ok: true, url: null });
    expect(normalizeSnapshotUrl("   ")).toEqual({ ok: true, url: null });
  });
  it("accepts TradingView snapshot and chart links, and forces https", () => {
    const snap = normalizeSnapshotUrl("https://www.tradingview.com/x/AbcDefGh/");
    expect(snap.ok).toBe(true);
    if (snap.ok) expect(snap.url).toBe("https://www.tradingview.com/x/AbcDefGh/");
    const chart = normalizeSnapshotUrl("http://tradingview.com/chart/BTCUSD/abc123/");
    expect(chart.ok).toBe(true);
    if (chart.ok) expect(chart.url).toBe("https://tradingview.com/chart/BTCUSD/abc123/");
    const s3 = normalizeSnapshotUrl("https://s3.tradingview.com/snapshots/foo.png");
    expect(s3.ok).toBe(true);
  });
  it("rejects non-TradingView or unsafe URLs", () => {
    expect(normalizeSnapshotUrl("not a url").ok).toBe(false);
    expect(normalizeSnapshotUrl("javascript:alert(1)").ok).toBe(false);
    expect(normalizeSnapshotUrl("https://evil.example/x/abc").ok).toBe(false);
    expect(normalizeSnapshotUrl("https://tradingview.com.evil.com/x/abc").ok).toBe(false);
  });
});

describe("buildAnalysis", () => {
  it("builds a complete analysis, filling a default title", () => {
    const res = buildAnalysis({
      symbol: "ETH/USD",
      interval: "4h",
      plan: plan({ symbol: "ETH/USD", inputs: { ...DEFAULT_INPUTS, side: "short", leverage: 25 } }),
      levels,
      notes: "  Bearish below entry  ",
      now: 1_700_000_000_000,
      id: "a1",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.analysis.title).toBe("ETH/USD 4h short");
    expect(res.analysis.notes).toBe("Bearish below entry");
    expect(res.analysis.snapshotUrl).toBeNull();
    expect(res.analysis.symbol).toBe("ETH/USD");
    expect(res.analysis.interval).toBe("4h");
    expect(res.analysis.side).toBe("short");
    expect(res.analysis.leverage).toBe(25);
    expect(res.analysis.levels).toEqual(levels);
    expect(res.analysis.plan.inputs.side).toBe("short");
    expect(res.analysis.savedAt).toBe(1_700_000_000_000);
  });
  it("keeps a custom title and a valid snapshot link", () => {
    const res = buildAnalysis({
      title: "  BTC bounce  ",
      symbol: "BTC/USD",
      interval: "1h",
      plan: plan(),
      levels,
      snapshotUrl: "https://www.tradingview.com/x/Hello123/",
      id: "a2",
      now: 1,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.analysis.title).toBe("BTC bounce");
    expect(res.analysis.snapshotUrl).toBe("https://www.tradingview.com/x/Hello123/");
  });
  it("rejects a bad market, interval, or snapshot link", () => {
    const market = buildAnalysis({ symbol: "DOGE/USD", interval: "1h", plan: plan(), levels });
    const interval = buildAnalysis({ symbol: "BTC/USD", interval: "2h", plan: plan(), levels });
    const snapshot = buildAnalysis({ symbol: "BTC/USD", interval: "1h", plan: plan(), levels, snapshotUrl: "https://example.com/x" });
    expect(market).toEqual({ ok: false, error: "market" });
    expect(interval).toEqual({ ok: false, error: "interval" });
    expect(snapshot).toEqual({ ok: false, error: "snapshot" });
  });
  it("drops invalid level prices", () => {
    const res = buildAnalysis({
      symbol: "BNB/USD",
      interval: "15m",
      plan: plan({ symbol: "BNB/USD" }),
      levels: { entry: 600, tp: -1, sl: 0, liq: Number.NaN },
      id: "a3",
      now: 1,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.analysis.levels).toEqual({ entry: 600, tp: null, sl: null, liq: null });
  });
});

describe("parse, add and remove", () => {
  const item = (id: string, savedAt = 1): ChartAnalysis => {
    const res = buildAnalysis({ symbol: "BTC/USD", interval: "1h", plan: plan(), levels, id, now: savedAt, title: id });
    if (!res.ok) throw new Error("setup");
    return res.analysis;
  };

  it("round-trips a valid analysis and skips junk", () => {
    const a = item("ok", 42);
    const parsed = parseAnalyses([a, { id: "x" }, "nope", null]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe("ok");
    expect(parsed[0].savedAt).toBe(42);
    expect(parseAnalysis(null)).toBeNull();
    expect(parseAnalyses({ not: "an array" })).toEqual([]);
  });
  it("adds to the front, replaces the same id, and caps the list", () => {
    const first = item("a", 1);
    const second = item("b", 2);
    const list = addAnalysis(addAnalysis([], first), second);
    expect(list.map((x) => x.id)).toEqual(["b", "a"]);
    const replaced = addAnalysis(list, { ...first, title: "updated", savedAt: 9 });
    expect(replaced[0].title).toBe("updated");
    expect(replaced.map((x) => x.id)).toEqual(["a", "b"]);
    const many = Array.from({ length: MAX_ANALYSES }, (_, i) => item(`i${i}`, i));
    const capped = addAnalysis(many, item("new", 99));
    expect(capped).toHaveLength(MAX_ANALYSES);
    expect(capped[0].id).toBe("new");
    expect(capped.some((x) => x.id === "i0")).toBe(true);
    expect(capped.some((x) => x.id === `i${MAX_ANALYSES - 1}`)).toBe(false);
  });
  it("removes by id and leaves the rest alone", () => {
    const list = addAnalysis(addAnalysis([], item("a")), item("b"));
    expect(removeAnalysis(list, "a").map((x) => x.id)).toEqual(["b"]);
    expect(removeAnalysis(list, "missing")).toHaveLength(2);
  });
});

describe("default title and Lagos timestamp", () => {
  it("names an analysis from market, timeframe and side", () => {
    expect(defaultAnalysisTitle("XAU/USD", "1d", "long")).toBe("XAU/USD 1d long");
  });
  it("formats a known instant in Africa/Lagos", () => {
    // 1 Dec 2026, 13:00 UTC = 14:00 Africa/Lagos (UTC+1)
    const stamp = fmtAnalysisTime(Date.UTC(2026, 11, 1, 13, 0, 0));
    expect(stamp).toBe("1 Dec 2026, 14:00 Africa/Lagos");
  });
  it("returns an empty string for an invalid date", () => {
    expect(fmtAnalysisTime(Number.NaN)).toBe("");
  });
});
