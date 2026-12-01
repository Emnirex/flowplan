"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmtPct, fmtPrice } from "@/lib/calc";
import type { MarketQuote } from "@/lib/markets";
import { DEFAULT_MARKET, isTradedSymbol } from "@/lib/markets";
import {
  DEFAULT_ALERT_STATE, MAX_HISTORY, evaluateAlerts, loadAlertState, newAlertId, notificationPermission, persistAlertState,
  requestNotificationPermission, showBrowserNotification, playAlertSound,
  type AlertHistoryItem, type AlertState, type MarketTick, type MoveWindow, type NotifPermission,
  type PlanLevel, type PlanSnapshot, type PriceDirection,
} from "@/lib/alerts";

export type ToastItem = AlertHistoryItem;

const fmt = { price: fmtPrice, pct: (n: number) => fmtPct(n, 2) };

function toTicks(quotes: MarketQuote[]): MarketTick[] {
  return quotes.map((q) => ({
    symbol: q.symbol,
    price: q.price,
    change5mPct: q.change5mPct ?? null,
    change1hPct: q.change1hPct ?? null,
  }));
}

export function useMarketAlerts(quotes: MarketQuote[], plan: PlanSnapshot) {
  const [state, setState] = useState<AlertState>(DEFAULT_ALERT_STATE);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [permission, setPermission] = useState<NotifPermission>("unsupported");
  const prevTicks = useRef<MarketTick[] | null>(null);
  const lastAnnounced = useRef<number | null>(null);
  const soundRef = useRef(state.prefs.sound);
  soundRef.current = state.prefs.sound;

  useEffect(() => {
    setPermission(notificationPermission());
    const loaded = loadAlertState();
    lastAnnounced.current = loaded.history[0]?.at ?? 0;
    setState(loaded);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    persistAlertState(state);
  }, [state, ready]);

  const announce = useCallback((items: AlertHistoryItem[]) => {
    if (!items.length) return;
    setToasts((prev) => [...items, ...prev].slice(0, 6));
    for (const item of items) showBrowserNotification(item.title, item.body);
    if (soundRef.current) playAlertSound();
  }, []);

  const quotesRef = useRef(quotes);
  const planRef = useRef(plan);
  quotesRef.current = quotes;
  planRef.current = plan;
  const quoteKey = quotes.map((q) => `${q.symbol}:${q.price}:${q.change5mPct}:${q.change1hPct}`).join("|");
  const planKey = `${plan.symbol}:${plan.levels.entry}:${plan.levels.tp}:${plan.levels.sl}:${plan.levels.liq}`;
  const rulesKey = [
    state.bigMove.enabled, state.bigMove.window, state.bigMove.thresholdPct, state.bigMove.cooldownMs,
    state.planAlerts.enabled, state.planAlerts.nearPct, JSON.stringify(state.planAlerts.armed),
    state.priceAlerts.map((a) => `${a.id}:${a.enabled}:${a.armed}:${a.price}:${a.direction}:${a.symbol}`).join(","),
  ].join("|");

  useEffect(() => {
    const latest = quotesRef.current;
    if (!latest.length) return;
    const ticks = toTicks(latest);
    const prev = prevTicks.current;
    const now = Date.now();
    const snapshot = planRef.current;
    setState((s) => evaluateAlerts(s, prev, ticks, snapshot, now, fmt).state);
    prevTicks.current = ticks;
  }, [quoteKey, planKey, rulesKey]);

  useEffect(() => {
    if (!ready) return;
    const newest = state.history[0];
    if (lastAnnounced.current == null) {
      lastAnnounced.current = newest?.at ?? 0;
      return;
    }
    if (!newest || newest.at <= lastAnnounced.current) return;
    const batch = state.history.filter((h) => h.at > lastAnnounced.current! && h.at === newest.at);
    lastAnnounced.current = newest.at;
    announce(batch);
  }, [ready, state.history, announce]);

  const requestPermission = useCallback(async () => {
    const p = await requestNotificationPermission();
    setPermission(p);
    return p;
  }, []);

  const addPriceAlert = useCallback((symbol: string, direction: PriceDirection, price: number) => {
    const sym = isTradedSymbol(symbol) ? symbol : DEFAULT_MARKET;
    if (!(price > 0)) return;
    setState((prev) => ({
      ...prev,
      priceAlerts: [
        { id: newAlertId(), symbol: sym, direction, price, enabled: true, armed: true, createdAt: Date.now() },
        ...prev.priceAlerts,
      ],
    }));
  }, []);

  const removePriceAlert = useCallback((id: string) => {
    setState((prev) => ({ ...prev, priceAlerts: prev.priceAlerts.filter((a) => a.id !== id) }));
  }, []);

  const rearmPriceAlert = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      priceAlerts: prev.priceAlerts.map((a) => (a.id === id ? { ...a, armed: true, enabled: true } : a)),
    }));
  }, []);

  const togglePriceAlert = useCallback((id: string, enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      priceAlerts: prev.priceAlerts.map((a) => (a.id === id ? { ...a, enabled } : a)),
    }));
  }, []);

  const setBigMove = useCallback((patch: { enabled?: boolean; window?: MoveWindow; thresholdPct?: number; cooldownMs?: number }) => {
    setState((prev) => ({ ...prev, bigMove: { ...prev.bigMove, ...patch } }));
  }, []);

  const setPlanAlerts = useCallback((patch: { enabled?: boolean; nearPct?: number; armed?: Partial<Record<PlanLevel, boolean>> }) => {
    setState((prev) => ({
      ...prev,
      planAlerts: {
        ...prev.planAlerts,
        ...("enabled" in patch ? { enabled: Boolean(patch.enabled) } : {}),
        ...("nearPct" in patch && patch.nearPct != null && patch.nearPct > 0 ? { nearPct: patch.nearPct } : {}),
        armed: { ...prev.planAlerts.armed, ...(patch.armed ?? {}) },
      },
    }));
  }, []);

  const rearmPlanLevel = useCallback((level: PlanLevel) => {
    setState((prev) => ({
      ...prev,
      planAlerts: { ...prev.planAlerts, armed: { ...prev.planAlerts.armed, [level]: true } },
    }));
  }, []);

  const setSound = useCallback((sound: boolean) => {
    setState((prev) => ({ ...prev, prefs: { ...prev.prefs, sound } }));
  }, []);

  const clearHistory = useCallback(() => {
    setState((prev) => ({ ...prev, history: [] }));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const testPing = useCallback(async () => {
    if (permission === "default") await requestPermission();
    const item: AlertHistoryItem = {
      id: newAlertId(),
      kind: "test",
      symbol: plan.symbol,
      title: "Test ping from FlowPlan",
      body: "Pop-ups and sound work while this tab is open, even in the background. They stop if you close the tab.",
      at: Date.now(),
    };
    setState((prev) => ({ ...prev, history: [item, ...prev.history].slice(0, MAX_HISTORY) }));
  }, [permission, plan.symbol, requestPermission]);

  const armedCount = useMemo(() => {
    const prices = state.priceAlerts.filter((a) => a.enabled && a.armed).length;
    const big = state.bigMove.enabled ? 1 : 0;
    const planOn = state.planAlerts.enabled ? 1 : 0;
    return prices + big + planOn;
  }, [state.priceAlerts, state.bigMove.enabled, state.planAlerts.enabled]);

  return {
    open,
    setOpen,
    toggle: () => setOpen((o) => !o),
    state,
    permission,
    requestPermission,
    addPriceAlert,
    removePriceAlert,
    rearmPriceAlert,
    togglePriceAlert,
    setBigMove,
    setPlanAlerts,
    rearmPlanLevel,
    setSound,
    clearHistory,
    testPing,
    toasts,
    dismissToast,
    armedCount,
  };
}
