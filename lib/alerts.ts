/**
 * Market-alert rules and localStorage helpers.
 * Trigger helpers are pure and unit-tested. Storage is browser-only.
 */
import { isTradedSymbol } from "./markets";

export const ALERTS_KEY = "flowplan.alerts.v1";
export const MAX_HISTORY = 50;

export type AlertKind = "price" | "big-move" | "plan" | "test";
export type PriceDirection = "above" | "below";
export type MoveWindow = "5m" | "1h";
export type PlanLevel = "entry" | "tp" | "sl" | "liq";

export const PLAN_LEVELS: readonly PlanLevel[] = ["entry", "tp", "sl", "liq"];

export const PLAN_LEVEL_LABEL: Record<PlanLevel, string> = {
  entry: "Entry",
  tp: "Take profit",
  sl: "Stop loss",
  liq: "Liquidation",
};

export interface PriceAlert {
  id: string;
  symbol: string;
  direction: PriceDirection;
  price: number;
  enabled: boolean;
  armed: boolean;
  createdAt: number;
}

export interface BigMoveSettings {
  enabled: boolean;
  window: MoveWindow;
  thresholdPct: number;
  cooldownMs: number;
  lastFiredAt: Record<string, number>;
}

export interface PlanAlertSettings {
  enabled: boolean;
  nearPct: number;
  armed: Record<PlanLevel, boolean>;
}

export interface AlertPrefs {
  sound: boolean;
}

export interface AlertHistoryItem {
  id: string;
  kind: AlertKind;
  symbol: string;
  title: string;
  body: string;
  at: number;
  level?: PlanLevel;
}

export interface AlertState {
  priceAlerts: PriceAlert[];
  bigMove: BigMoveSettings;
  planAlerts: PlanAlertSettings;
  prefs: AlertPrefs;
  history: AlertHistoryItem[];
}

export interface MarketTick {
  symbol: string;
  price: number;
  change5mPct: number | null;
  change1hPct: number | null;
}

export interface PlanSnapshot {
  symbol: string;
  levels: Record<PlanLevel, number | null>;
}

export interface EvaluateResult {
  state: AlertState;
  fired: AlertHistoryItem[];
}

export const DEFAULT_ALERT_STATE: AlertState = {
  priceAlerts: [],
  bigMove: {
    enabled: false,
    window: "5m",
    thresholdPct: 2,
    cooldownMs: 15 * 60 * 1000,
    lastFiredAt: {},
  },
  planAlerts: {
    enabled: false,
    nearPct: 0.5,
    armed: { entry: false, tp: true, sl: true, liq: true },
  },
  prefs: { sound: true },
  history: [],
};

export function newAlertId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Fire when price crosses the level. Needs a previous tick; already-past prices do not fire. */
export function didPriceCross(alert: PriceAlert, prev: number | null, curr: number): boolean {
  if (!alert.enabled || !alert.armed) return false;
  if (!(alert.price > 0) || !(curr > 0)) return false;
  if (prev == null || !(prev > 0)) return false;
  if (alert.direction === "above") return prev < alert.price && curr >= alert.price;
  return prev > alert.price && curr <= alert.price;
}

export function shouldFireBigMove(opts: {
  enabled: boolean;
  changePct: number | null;
  thresholdPct: number;
  lastFiredAt: number | undefined;
  now: number;
  cooldownMs: number;
}): boolean {
  if (!opts.enabled) return false;
  if (opts.changePct == null || !isFinite(opts.changePct)) return false;
  if (!(opts.thresholdPct > 0)) return false;
  if (Math.abs(opts.changePct) < opts.thresholdPct) return false;
  if (opts.lastFiredAt != null && opts.now - opts.lastFiredAt < opts.cooldownMs) return false;
  return true;
}

/** True when price is within nearPct percent of a plan level (inclusive). */
export function isNearLevel(price: number, level: number | null | undefined, nearPct: number): boolean {
  if (level == null || !(level > 0) || !(price > 0) || !(nearPct > 0)) return false;
  return (Math.abs(price - level) / level) * 100 <= nearPct;
}

export function planLevelsHit(
  price: number,
  levels: Record<PlanLevel, number | null>,
  nearPct: number,
  armed: Record<PlanLevel, boolean>,
): PlanLevel[] {
  const hits: PlanLevel[] = [];
  for (const level of PLAN_LEVELS) {
    if (!armed[level]) continue;
    if (isNearLevel(price, levels[level], nearPct)) hits.push(level);
  }
  return hits;
}

export function priceAlertMessage(
  alert: Pick<PriceAlert, "symbol" | "direction" | "price">,
  lastPrice: number,
  fmt: (n: number) => string = String,
): { title: string; body: string } {
  const dir = alert.direction === "above" ? "above" : "below";
  return {
    title: `${alert.symbol} crossed ${dir} ${fmt(alert.price)}`,
    body: `Last price ${fmt(lastPrice)}. This alert is now paused until you tap Watch again.`,
  };
}

export function bigMoveMessage(
  symbol: string,
  changePct: number,
  window: MoveWindow,
  fmtPct: (n: number) => string = (n) => `${n}%`,
): { title: string; body: string } {
  const label = window === "5m" ? "5 minutes" : "1 hour";
  return {
    title: `${symbol} moved ${fmtPct(changePct)} in ${label}`,
    body: "A quick move on a market you are watching. The next ping for this market waits for the cooldown.",
  };
}

export function planAlertMessage(
  symbol: string,
  level: PlanLevel,
  levelPrice: number,
  lastPrice: number,
  nearPct: number,
  fmt: (n: number) => string = String,
): { title: string; body: string } {
  return {
    title: `${symbol} is close to your ${PLAN_LEVEL_LABEL[level]}`,
    body: `Price ${fmt(lastPrice)} is within ${nearPct}% of ${PLAN_LEVEL_LABEL[level]} at ${fmt(levelPrice)}. Tap Watch again if you want another ping on this level.`,
  };
}

function makeItem(
  kind: AlertKind,
  symbol: string,
  msg: { title: string; body: string },
  now: number,
  level?: PlanLevel,
): AlertHistoryItem {
  return { id: newAlertId(), kind, symbol, title: msg.title, body: msg.body, at: now, level };
}

/**
 * Apply alert rules to a new set of market ticks.
 * Price alerts need a previous tick to detect a cross. Big-move and plan alerts
 * can fire on the first sample. Returns the same state object when nothing fires.
 */
export interface AlertFormatters {
  price?: (n: number) => string;
  pct?: (n: number) => string;
}

export function evaluateAlerts(
  state: AlertState,
  prevTicks: MarketTick[] | null,
  ticks: MarketTick[],
  plan: PlanSnapshot,
  now: number,
  fmt: AlertFormatters = {},
): EvaluateResult {
  const fmtPrice = fmt.price ?? String;
  const fmtPct = fmt.pct ?? ((n: number) => `${n}%`);
  const fired: AlertHistoryItem[] = [];
  let priceAlerts = state.priceAlerts;
  let bigMove = state.bigMove;
  let planAlerts = state.planAlerts;

  const prevBy = new Map((prevTicks ?? []).map((t) => [t.symbol, t]));
  const currBy = new Map(ticks.map((t) => [t.symbol, t]));

  priceAlerts = priceAlerts.map((alert) => {
    const curr = currBy.get(alert.symbol);
    const prev = prevBy.get(alert.symbol);
    if (!curr || !didPriceCross(alert, prev?.price ?? null, curr.price)) return alert;
    fired.push(makeItem("price", alert.symbol, priceAlertMessage(alert, curr.price, fmtPrice), now));
    return { ...alert, armed: false };
  });

  if (bigMove.enabled) {
    const lastFiredAt = { ...bigMove.lastFiredAt };
    let changed = false;
    for (const tick of ticks) {
      const changePct = bigMove.window === "5m" ? tick.change5mPct : tick.change1hPct;
      if (
        !shouldFireBigMove({
          enabled: true,
          changePct,
          thresholdPct: bigMove.thresholdPct,
          lastFiredAt: lastFiredAt[tick.symbol],
          now,
          cooldownMs: bigMove.cooldownMs,
        })
      ) {
        continue;
      }
      fired.push(makeItem("big-move", tick.symbol, bigMoveMessage(tick.symbol, changePct as number, bigMove.window, fmtPct), now));
      lastFiredAt[tick.symbol] = now;
      changed = true;
    }
    if (changed) bigMove = { ...bigMove, lastFiredAt };
  }

  if (planAlerts.enabled) {
    const tick = currBy.get(plan.symbol);
    if (tick) {
      const hits = planLevelsHit(tick.price, plan.levels, planAlerts.nearPct, planAlerts.armed);
      if (hits.length) {
        const armed = { ...planAlerts.armed };
        for (const level of hits) {
          const levelPrice = plan.levels[level];
          if (levelPrice == null) continue;
          fired.push(
            makeItem("plan", plan.symbol, planAlertMessage(plan.symbol, level, levelPrice, tick.price, planAlerts.nearPct, fmtPrice), now, level),
          );
          armed[level] = false;
        }
        planAlerts = { ...planAlerts, armed };
      }
    }
  }

  if (!fired.length) return { state, fired };
  return {
    state: {
      ...state,
      priceAlerts,
      bigMove,
      planAlerts,
      history: [...fired, ...state.history].slice(0, MAX_HISTORY),
    },
    fired,
  };
}

function isDirection(v: unknown): v is PriceDirection {
  return v === "above" || v === "below";
}
function isWindow(v: unknown): v is MoveWindow {
  return v === "5m" || v === "1h";
}

function parsePriceAlert(raw: unknown): PriceAlert | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return null;
  const symbol = typeof o.symbol === "string" && isTradedSymbol(o.symbol) ? o.symbol : null;
  if (!symbol || !isDirection(o.direction)) return null;
  const price = Number(o.price);
  if (!(price > 0)) return null;
  return {
    id: o.id,
    symbol,
    direction: o.direction,
    price,
    enabled: o.enabled !== false,
    armed: o.armed !== false,
    createdAt: typeof o.createdAt === "number" && isFinite(o.createdAt) ? o.createdAt : 0,
  };
}

function parseState(raw: unknown): AlertState {
  const base: AlertState = {
    priceAlerts: [],
    bigMove: { ...DEFAULT_ALERT_STATE.bigMove, lastFiredAt: {} },
    planAlerts: { ...DEFAULT_ALERT_STATE.planAlerts, armed: { ...DEFAULT_ALERT_STATE.planAlerts.armed } },
    prefs: { ...DEFAULT_ALERT_STATE.prefs },
    history: [],
  };
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  if (Array.isArray(o.priceAlerts)) {
    base.priceAlerts = o.priceAlerts.map(parsePriceAlert).filter((a): a is PriceAlert => a != null);
  }
  if (o.bigMove && typeof o.bigMove === "object") {
    const b = o.bigMove as Record<string, unknown>;
    base.bigMove = {
      enabled: Boolean(b.enabled),
      window: isWindow(b.window) ? b.window : "5m",
      thresholdPct: typeof b.thresholdPct === "number" && b.thresholdPct > 0 ? b.thresholdPct : 2,
      cooldownMs: typeof b.cooldownMs === "number" && b.cooldownMs >= 0 ? b.cooldownMs : 15 * 60 * 1000,
      lastFiredAt:
        b.lastFiredAt && typeof b.lastFiredAt === "object"
          ? Object.fromEntries(
              Object.entries(b.lastFiredAt as Record<string, unknown>).filter(
                ([k, v]) => typeof k === "string" && typeof v === "number" && isFinite(v),
              ) as [string, number][],
            )
          : {},
    };
  }
  if (o.planAlerts && typeof o.planAlerts === "object") {
    const p = o.planAlerts as Record<string, unknown>;
    const armedIn = p.armed && typeof p.armed === "object" ? (p.armed as Record<string, unknown>) : {};
    base.planAlerts = {
      enabled: Boolean(p.enabled),
      nearPct: typeof p.nearPct === "number" && p.nearPct > 0 ? p.nearPct : 0.5,
      armed: {
        entry: armedIn.entry === true, // live price is the entry, so this stays off unless you turn it on
        tp: armedIn.tp !== false,
        sl: armedIn.sl !== false,
        liq: armedIn.liq !== false,
      },
    };
  }
  if (o.prefs && typeof o.prefs === "object") {
    base.prefs = { sound: (o.prefs as { sound?: unknown }).sound !== false };
  }
  if (Array.isArray(o.history)) {
    base.history = o.history
      .filter((h) => h && typeof h === "object" && typeof (h as AlertHistoryItem).id === "string" && typeof (h as AlertHistoryItem).title === "string")
      .slice(0, MAX_HISTORY) as AlertHistoryItem[];
  }
  return base;
}

export function loadAlertState(): AlertState {
  if (typeof window === "undefined") return parseState(null);
  try {
    const raw = window.localStorage.getItem(ALERTS_KEY);
    if (!raw) return parseState(null);
    return parseState(JSON.parse(raw));
  } catch {
    return parseState(null);
  }
}

export function persistAlertState(state: AlertState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ALERTS_KEY, JSON.stringify(state));
  } catch {
    /* quota or private mode */
  }
}

export type NotifPermission = "unsupported" | "default" | "granted" | "denied";

export function notificationPermission(): NotifPermission {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifPermission> {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return notificationPermission();
  }
}

export function showBrowserNotification(title: string, body: string): boolean {
  if (typeof window === "undefined" || typeof Notification === "undefined") return false;
  if (Notification.permission !== "granted") return false;
  try {
    const n = new Notification(title, { body, icon: "/flowplan-logo.png" });
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        /* ignore */
      }
    };
    return true;
  } catch {
    return false;
  }
}

let audioCtx: AudioContext | null = null;

export function playAlertSound(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1174, now + 0.11);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.34);
  } catch {
    /* autoplay or missing AudioContext */
  }
}

