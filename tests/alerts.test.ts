import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALERT_STATE, MAX_HISTORY, didPriceCross, evaluateAlerts, isNearLevel, planLevelsHit,
  shouldFireBigMove, type AlertState, type MarketTick, type PlanSnapshot, type PriceAlert,
} from "../lib/alerts";
import { changeOverWindow, changesFromCandles, rangeFromCandles } from "../lib/refQuotes";

const alert = (o: Partial<PriceAlert> = {}): PriceAlert => ({
  id: "a1",
  symbol: "BTC/USD",
  direction: "above",
  price: 100_000,
  enabled: true,
  armed: true,
  createdAt: 1,
  ...o,
});

const tick = (symbol: string, price: number, extra: Partial<MarketTick> = {}): MarketTick => ({
  symbol,
  price,
  change5mPct: null,
  change1hPct: null,
  ...extra,
});

const plan: PlanSnapshot = {
  symbol: "BTC/USD",
  levels: { entry: 100_000, tp: 105_000, sl: 95_000, liq: 90_000 },
};

describe("didPriceCross", () => {
  it("fires when price crosses above the level (touch counts)", () => {
    expect(didPriceCross(alert(), 99_999, 100_000)).toBe(true);
    expect(didPriceCross(alert(), 99_000, 101_000)).toBe(true);
  });
  it("fires when price crosses below the level (touch counts)", () => {
    expect(didPriceCross(alert({ direction: "below" }), 100_001, 100_000)).toBe(true);
    expect(didPriceCross(alert({ direction: "below" }), 101_000, 99_000)).toBe(true);
  });
  it("does not fire without a previous tick, or if already on the far side", () => {
    expect(didPriceCross(alert(), null, 101_000)).toBe(false);
    expect(didPriceCross(alert(), 100_000, 101_000)).toBe(false);
    expect(didPriceCross(alert(), 101_000, 102_000)).toBe(false);
    expect(didPriceCross(alert({ direction: "below" }), 100_000, 99_000)).toBe(false);
    expect(didPriceCross(alert({ direction: "below" }), 99_000, 98_000)).toBe(false);
  });
  it("does not fire when disabled, disarmed, or given invalid prices", () => {
    expect(didPriceCross(alert({ enabled: false }), 99_000, 101_000)).toBe(false);
    expect(didPriceCross(alert({ armed: false }), 99_000, 101_000)).toBe(false);
    expect(didPriceCross(alert(), 99_000, 0)).toBe(false);
    expect(didPriceCross(alert(), 99_000, NaN)).toBe(false);
    expect(didPriceCross(alert({ price: 0 }), 99_000, 101_000)).toBe(false);
    expect(didPriceCross(alert(), 0, 101_000)).toBe(false);
  });
  it("does not fire when price moves the other way", () => {
    expect(didPriceCross(alert(), 101_000, 99_000)).toBe(false);
    expect(didPriceCross(alert({ direction: "below" }), 99_000, 101_000)).toBe(false);
  });
});

describe("shouldFireBigMove", () => {
  const base = {
    enabled: true,
    changePct: 2,
    thresholdPct: 2,
    lastFiredAt: undefined as number | undefined,
    now: 1_000_000,
    cooldownMs: 15 * 60 * 1000,
  };
  it("fires when the move meets the threshold, including a down move", () => {
    expect(shouldFireBigMove(base)).toBe(true);
    expect(shouldFireBigMove({ ...base, changePct: -2 })).toBe(true);
    expect(shouldFireBigMove({ ...base, changePct: 3.5 })).toBe(true);
  });
  it("does not fire below the threshold, or with missing/invalid data", () => {
    expect(shouldFireBigMove({ ...base, changePct: 1.99 })).toBe(false);
    expect(shouldFireBigMove({ ...base, changePct: null })).toBe(false);
    expect(shouldFireBigMove({ ...base, changePct: NaN })).toBe(false);
    expect(shouldFireBigMove({ ...base, thresholdPct: 0 })).toBe(false);
    expect(shouldFireBigMove({ ...base, enabled: false })).toBe(false);
  });
  it("respects the cooldown, then allows a later ping", () => {
    const cd = 15 * 60 * 1000;
    expect(shouldFireBigMove({ ...base, lastFiredAt: base.now - cd + 1, cooldownMs: cd })).toBe(false);
    expect(shouldFireBigMove({ ...base, lastFiredAt: base.now - cd, cooldownMs: cd })).toBe(true);
    expect(shouldFireBigMove({ ...base, lastFiredAt: base.now - cd - 1, cooldownMs: cd })).toBe(true);
  });
});

describe("plan level proximity", () => {
  it("is inclusive at the exact nearPct boundary", () => {
    expect(isNearLevel(100_500, 100_000, 0.5)).toBe(true);
    expect(isNearLevel(99_500, 100_000, 0.5)).toBe(true);
    expect(isNearLevel(100_501, 100_000, 0.5)).toBe(false);
    expect(isNearLevel(100_000, 100_000, 0.5)).toBe(true);
  });
  it("rejects invalid inputs", () => {
    expect(isNearLevel(100, null, 0.5)).toBe(false);
    expect(isNearLevel(100, 0, 0.5)).toBe(false);
    expect(isNearLevel(0, 100, 0.5)).toBe(false);
    expect(isNearLevel(100, 100, 0)).toBe(false);
    expect(isNearLevel(100, 100, -1)).toBe(false);
  });
  it("only returns armed levels that are near", () => {
    const levels = { entry: 100_000, tp: 105_000, sl: 95_000, liq: 90_000 };
    expect(planLevelsHit(100_400, levels, 0.5, { entry: true, tp: true, sl: true, liq: true })).toEqual(["entry"]);
    expect(planLevelsHit(100_400, levels, 0.5, { entry: false, tp: true, sl: true, liq: true })).toEqual([]);
    expect(planLevelsHit(104_800, levels, 0.5, { entry: true, tp: true, sl: true, liq: true })).toEqual(["tp"]);
    expect(planLevelsHit(90_200, levels, 0.5, { entry: true, tp: true, sl: true, liq: true })).toEqual(["liq"]);
  });
});

describe("evaluateAlerts", () => {
  const empty: AlertState = {
    ...DEFAULT_ALERT_STATE,
    priceAlerts: [],
    bigMove: { ...DEFAULT_ALERT_STATE.bigMove, lastFiredAt: {} },
    planAlerts: { ...DEFAULT_ALERT_STATE.planAlerts, armed: { entry: true, tp: true, sl: true, liq: true } },
    prefs: { sound: true },
    history: [],
  };

  it("returns the same state object when nothing fires", () => {
    const state = { ...empty, priceAlerts: [alert()] };
    const ticks = [tick("BTC/USD", 99_000)];
    const res = evaluateAlerts(state, [tick("BTC/USD", 98_000)], ticks, plan, 10);
    expect(res.fired).toEqual([]);
    expect(res.state).toBe(state);
  });

  it("fires a price alert on a cross, then disarms it", () => {
    const state = { ...empty, priceAlerts: [alert()] };
    const res = evaluateAlerts(state, [tick("BTC/USD", 99_000)], [tick("BTC/USD", 100_500)], plan, 50);
    expect(res.fired).toHaveLength(1);
    expect(res.fired[0].kind).toBe("price");
    expect(res.fired[0].symbol).toBe("BTC/USD");
    expect(res.fired[0].title).toContain("above");
    expect(res.state.priceAlerts[0].armed).toBe(false);
    const again = evaluateAlerts(res.state, [tick("BTC/USD", 99_000)], [tick("BTC/USD", 100_500)], plan, 60);
    expect(again.fired).toEqual([]);
  });

  it("does not fire a price alert on the first tick (no previous price)", () => {
    const state = { ...empty, priceAlerts: [alert()] };
    const res = evaluateAlerts(state, null, [tick("BTC/USD", 101_000)], plan, 10);
    expect(res.fired).toEqual([]);
    expect(res.state).toBe(state);
  });

  it("fires a big-move alert, records cooldown, and skips the next tick inside it", () => {
    const state: AlertState = {
      ...empty,
      bigMove: { enabled: true, window: "5m", thresholdPct: 2, cooldownMs: 15 * 60 * 1000, lastFiredAt: {} },
    };
    const ticks = [tick("ETH/USD", 3000, { change5mPct: -2.4 })];
    const res = evaluateAlerts(state, ticks, ticks, plan, 1_000_000);
    expect(res.fired).toHaveLength(1);
    expect(res.fired[0].kind).toBe("big-move");
    expect(res.fired[0].title).toContain("ETH/USD");
    expect(res.state.bigMove.lastFiredAt["ETH/USD"]).toBe(1_000_000);
    const soon = evaluateAlerts(res.state, ticks, ticks, plan, 1_000_000 + 15 * 60 * 1000 - 1);
    expect(soon.fired).toEqual([]);
    const later = evaluateAlerts(res.state, ticks, ticks, plan, 1_000_000 + 15 * 60 * 1000);
    expect(later.fired).toHaveLength(1);
  });

  it("uses the 1h change when that window is selected", () => {
    const state: AlertState = {
      ...empty,
      bigMove: { enabled: true, window: "1h", thresholdPct: 3, cooldownMs: 60_000, lastFiredAt: {} },
    };
    const ticks = [tick("BNB/USD", 600, { change5mPct: 9, change1hPct: 1 })];
    const res = evaluateAlerts(state, ticks, ticks, plan, 1);
    expect(res.fired).toEqual([]);
    const hot = evaluateAlerts(state, ticks, [tick("BNB/USD", 600, { change5mPct: 0.1, change1hPct: 3 })], plan, 1);
    expect(hot.fired).toHaveLength(1);
  });

  it("fires plan alerts for armed near levels and disarms only those levels", () => {
    const state: AlertState = {
      ...empty,
      planAlerts: { enabled: true, nearPct: 0.5, armed: { entry: true, tp: true, sl: true, liq: true } },
    };
    const res = evaluateAlerts(state, null, [tick("BTC/USD", 100_400)], plan, 20);
    expect(res.fired).toHaveLength(1);
    expect(res.fired[0].kind).toBe("plan");
    expect(res.fired[0].level).toBe("entry");
    expect(res.state.planAlerts.armed.entry).toBe(false);
    expect(res.state.planAlerts.armed.tp).toBe(true);
  });

  it("can fire more than one kind on the same tick and caps history", () => {
    const history = Array.from({ length: MAX_HISTORY }, (_, i) => ({
      id: `h${i}`,
      kind: "test" as const,
      symbol: "BTC/USD",
      title: `old ${i}`,
      body: "",
      at: i,
    }));
    const state: AlertState = {
      ...empty,
      priceAlerts: [alert({ price: 100_000 })],
      planAlerts: { enabled: true, nearPct: 0.5, armed: { entry: true, tp: true, sl: true, liq: true } },
      history,
    };
    const res = evaluateAlerts(state, [tick("BTC/USD", 99_000)], [tick("BTC/USD", 100_200)], plan, 99);
    expect(res.fired.length).toBeGreaterThanOrEqual(2);
    expect(res.state.history).toHaveLength(MAX_HISTORY);
    expect(res.state.history[0].at).toBe(99);
  });
});

describe("changeOverWindow", () => {
  const now = 1_000_000;
  const candles = [
    { time: now - 3600, close: 100 },
    { time: now - 300, close: 110 },
    { time: now, close: 121 },
  ];
  it("computes 5m and 1h moves from the close at or before the cutoff", () => {
    expect(changeOverWindow(candles, now, 300)).toBeCloseTo(10, 6); // 110 → 121
    expect(changeOverWindow(candles, now, 3600)).toBeCloseTo(21, 6); // 100 → 121
  });
  it("returns null without enough history or with invalid data", () => {
    expect(changeOverWindow([], now, 300)).toBeNull();
    expect(changeOverWindow(candles.slice(0, 1), now, 300)).toBeNull();
    expect(changeOverWindow([{ time: now - 60, close: 100 }, { time: now, close: 110 }], now, 3600)).toBeNull();
    expect(changeOverWindow(candles, now, 0)).toBeNull();
  });
  it("uses the oldest close when history is at least 80% of the window", () => {
    const short = [
      { time: now - 48 * 60, close: 50 }, // 48m = 80% of 1h
      { time: now, close: 55 },
    ];
    expect(changeOverWindow(short, now, 3600)).toBeCloseTo(10, 6);
  });
  it("fills 5m / 1h / 24h from the same series", () => {
    const day = [
      { time: now - 86400, close: 200 },
      { time: now - 3600, close: 220 },
      { time: now - 300, close: 230 },
      { time: now, close: 240 },
    ];
    const c = changesFromCandles(day, now);
    expect(c.change5mPct).toBeCloseTo((240 - 230) / 230 * 100, 6);
    expect(c.change1hPct).toBeCloseTo((240 - 220) / 220 * 100, 6);
    expect(c.change24hPct).toBeCloseTo((240 - 200) / 200 * 100, 6);
    expect(c.high24h).toBe(240);
    expect(c.low24h).toBe(200);
  });
  it("takes 24h high and low from candle highs and lows", () => {
    const day = [
      { time: now - 86400, close: 200, high: 210, low: 190 },
      { time: now - 3600, close: 220, high: 250, low: 215 },
      { time: now, close: 240, high: 245, low: 230 },
    ];
    expect(rangeFromCandles(day, now)).toEqual({ high: 250, low: 190 });
    expect(rangeFromCandles([], now)).toEqual({ high: null, low: null });
  });
});
