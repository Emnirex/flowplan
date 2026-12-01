"use client";
import { useEffect, useState } from "react";
import { fmtPrice } from "@/lib/calc";
import { DEFAULT_MARKET, TRADED_MARKETS } from "@/lib/markets";
import {
  PLAN_LEVEL_LABEL, PLAN_LEVELS, type AlertHistoryItem, type AlertState, type MoveWindow,
  type NotifPermission, type PlanLevel, type PriceDirection,
} from "@/lib/alerts";
import type { useMarketAlerts } from "./useMarketAlerts";

type AlertsApi = ReturnType<typeof useMarketAlerts>;

function fmtWhen(ms: number): string {
  const d = new Date(ms);
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date}, ${time} Africa/Lagos`;
}

function permissionCopy(p: NotifPermission): { label: string; help: string } {
  if (p === "granted") {
    return { label: "Pop-ups are on", help: "You'll also get a pop-up if this tab is in the background. If you close the tab, pings stop." };
  }
  if (p === "denied") {
    return { label: "Pop-ups are blocked", help: "Your browser is blocking pop-ups. You can still use the banner and sound here. To allow pop-ups, open your browser settings for this site." };
  }
  if (p === "unsupported") {
    return { label: "Pop-ups not available", help: "This browser (phones and Pi Browser often do this) can't show pop-ups. You'll still get a banner here, and optional sound." };
  }
  return { label: "Pop-ups are off", help: "Turn them on to get a pop-up even if this tab is in the background. This only works while FlowPlan is open." };
}

export function AlertToasts({ toasts, onDismiss, panelOpen }: { toasts: AlertHistoryItem[]; onDismiss: (id: string) => void; panelOpen?: boolean }) {
  useEffect(() => {
    if (!toasts.length) return;
    const timers = toasts.map((t) => window.setTimeout(() => onDismiss(t.id), 8000));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [toasts, onDismiss]);
  if (!toasts.length) return null;
  return (
    <div className={`alert-toasts ${panelOpen ? "with-panel" : ""}`} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`alert-toast kind-${t.kind}`}>
          <div>
            <strong>{t.title}</strong>
            <p>{t.body}</p>
            <small>{fmtWhen(t.at)}</small>
          </div>
          <button type="button" onClick={() => onDismiss(t.id)} aria-label="Dismiss">✕</button>
        </div>
      ))}
    </div>
  );
}

export function AlertsButton({ count, open, onClick }: { count: number; open: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`btn-alerts bell-only ${open ? "on" : ""}`} onClick={onClick} aria-expanded={open} aria-controls="alerts-panel" aria-label="Alerts">
      <span className="bell" aria-hidden="true">⌁</span>
      <span className="btn-alerts-label">Alerts</span>
      {count > 0 && <span className="alerts-count">{count}</span>}
    </button>
  );
}

const COOLDOWNS: { label: string; ms: number }[] = [
  { label: "5 min", ms: 5 * 60 * 1000 },
  { label: "15 min", ms: 15 * 60 * 1000 },
  { label: "30 min", ms: 30 * 60 * 1000 },
  { label: "60 min", ms: 60 * 60 * 1000 },
];

export default function AlertsPanel({ api, symbol, embedded }: { api: AlertsApi; symbol: string; embedded?: boolean }) {
  const { state, permission, requestPermission, addPriceAlert, removePriceAlert, rearmPriceAlert, togglePriceAlert,
    setBigMove, setPlanAlerts, rearmPlanLevel, setSound, clearHistory, testPing, setOpen } = api;
  const [newSymbol, setNewSymbol] = useState(symbol || DEFAULT_MARKET);
  const [direction, setDirection] = useState<PriceDirection>("above");
  const [newPrice, setNewPrice] = useState("");

  useEffect(() => {
    if (symbol) setNewSymbol(symbol);
  }, [symbol]);

  const copy = permissionCopy(permission);
  const add = () => {
    const n = Number(newPrice);
    if (!(n > 0)) return;
    addPriceAlert(newSymbol, direction, n);
    setNewPrice("");
  };

  return (
    <div className={`alerts-root ${embedded ? "embedded" : ""}`}>
      {!embedded && <button type="button" className="alerts-backdrop" aria-label="Close alerts" onClick={() => setOpen(false)} />}
      <section className={`alerts-panel ${embedded ? "embedded" : ""}`} id={embedded ? "alerts-dock" : "alerts-panel"} role={embedded ? "region" : "dialog"} aria-label="Market alerts">
        <header className="alerts-head">
          <div>
            <div className="alerts-name">Alerts</div>
            <div className="alerts-sub">Get a ping when price hits a level you set</div>
          </div>
          {!embedded && <button type="button" className="ai-close" onClick={() => setOpen(false)} aria-label="Close alerts">✕</button>}
        </header>

        <div className="alerts-body">
          <div className="alerts-block">
            <div className="alerts-perm">
              <div>
                <b>{copy.label}</b>
                <p>{copy.help}</p>
              </div>
              {permission === "default" || permission === "denied" ? (
                <button type="button" className="small-btn accent" onClick={() => void requestPermission()}>
                  {permission === "denied" ? "Check again" : "Turn on pop-ups"}
                </button>
              ) : null}
            </div>
            <div className="alerts-actions">
              <label className="switch">
                <input type="checkbox" checked={state.prefs.sound} onChange={(e) => setSound(e.target.checked)} />
                Sound
              </label>
              <button type="button" className="small-btn" onClick={() => void testPing()}>Send a test ping</button>
            </div>
          </div>

          <div className="alerts-block">
            <div className="kicker">Price alerts</div>
            <p className="note">Ping me when a market goes above or below a price. Each alert pings once, then you can watch again.</p>
            <div className="alert-add">
              <label>
                Market
                <select value={newSymbol} onChange={(e) => setNewSymbol(e.target.value)} aria-label="Alert market">
                  {TRADED_MARKETS.map((m) => (
                    <option key={m.symbol} value={m.symbol}>{m.symbol}</option>
                  ))}
                </select>
              </label>
              <label>
                When
                <select value={direction} onChange={(e) => setDirection(e.target.value as PriceDirection)} aria-label="Above or below">
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
              </label>
              <label>
                Price
                <input
                  inputMode="decimal"
                  value={newPrice}
                  onChange={(e) => setNewPrice(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") add(); }}
                  placeholder="e.g. 100000"
                  aria-label="Alert price"
                />
              </label>
              <button type="button" className="small-btn accent" onClick={add} disabled={!(Number(newPrice) > 0)}>Add</button>
            </div>
            {state.priceAlerts.length === 0 ? (
              <p className="note">No price alerts yet.</p>
            ) : (
              <ul className="alert-list">
                {state.priceAlerts.map((a) => (
                  <li key={a.id} className={!a.enabled ? "off" : !a.armed ? "paused" : ""}>
                    <label className="switch tight">
                      <input type="checkbox" checked={a.enabled} onChange={(e) => togglePriceAlert(a.id, e.target.checked)} aria-label={`${a.symbol} alert on`} />
                    </label>
                    <div>
                      <b>{a.symbol} {a.direction} {fmtPrice(a.price)}</b>
                      <span>{!a.enabled ? "Off" : a.armed ? "Watching" : "Already pinged"}</span>
                    </div>
                    <div className="alert-row-actions">
                      {!a.armed && <button type="button" className="small-btn" onClick={() => rearmPriceAlert(a.id)}>Watch again</button>}
                      <button type="button" className="small-btn danger" onClick={() => removePriceAlert(a.id)}>Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="alerts-block">
            <div className="kicker">Big moves</div>
            <label className="switch">
              <input type="checkbox" checked={state.bigMove.enabled} onChange={(e) => setBigMove({ enabled: e.target.checked })} />
              Tell me when a market moves quickly
            </label>
            <p className="note">Watches all four markets. After a ping, it waits before pinging that market again.</p>
            <div className="alert-add compact">
              <label>
                If it moves
                <div className="box">
                  <input
                    inputMode="decimal"
                    aria-label="Big move percent"
                    value={String(state.bigMove.thresholdPct)}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (e.target.value === "") return;
                      if (isFinite(n) && n > 0) setBigMove({ thresholdPct: Math.min(50, n) });
                    }}
                  />
                  <span className="unit">%</span>
                </div>
              </label>
              <label>
                In
                <select
                  value={state.bigMove.window}
                  onChange={(e) => setBigMove({ window: e.target.value as MoveWindow })}
                  aria-label="Big move window"
                >
                  <option value="5m">5 minutes</option>
                  <option value="1h">1 hour</option>
                </select>
              </label>
              <label>
                Then wait
                <select
                  value={String(state.bigMove.cooldownMs)}
                  onChange={(e) => setBigMove({ cooldownMs: Number(e.target.value) })}
                  aria-label="Big move cooldown"
                >
                  {COOLDOWNS.map((c) => (
                    <option key={c.ms} value={c.ms}>{c.label}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <PlanBlock state={state} setPlanAlerts={setPlanAlerts} rearmPlanLevel={rearmPlanLevel} />

          <div className="alerts-block">
            <div className="kicker">Recent pings <span>{state.history.length ? `${state.history.length}` : "none yet"}</span></div>
            {state.history.length === 0 ? (
              <p className="note">Nothing has pinged yet. Add an alert, or send a test ping.</p>
            ) : (
              <>
                <ul className="alert-history">
                  {state.history.map((h) => (
                    <li key={h.id}>
                      <b>{h.title}</b>
                      <span>{h.body}</span>
                      <small>{fmtWhen(h.at)}</small>
                    </li>
                  ))}
                </ul>
                <button type="button" className="small-btn" onClick={clearHistory}>Clear history</button>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function PlanBlock({
  state, setPlanAlerts, rearmPlanLevel,
}: {
  state: AlertState;
  setPlanAlerts: AlertsApi["setPlanAlerts"];
  rearmPlanLevel: AlertsApi["rearmPlanLevel"];
}) {
  return (
    <div className="alerts-block">
      <div className="kicker">Plan alerts</div>
      <label className="switch">
        <input type="checkbox" checked={state.planAlerts.enabled} onChange={(e) => setPlanAlerts({ enabled: e.target.checked })} />
        Tell me when price is close to my current plan
      </label>
      <p className="note">Uses the take profit, stop loss and liquidation of the plan on screen. Each level pings once, then you can watch it again. Entry is the live price, so it stays off unless you turn it on.</p>
      <label className="alert-near">
        Within
        <div className="box">
          <input
            inputMode="decimal"
            aria-label="Plan alert percent"
            value={String(state.planAlerts.nearPct)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (isFinite(n) && n > 0) setPlanAlerts({ nearPct: Math.min(10, n) });
            }}
          />
          <span className="unit">%</span>
        </div>
        of a level
      </label>
      <div className="plan-levels">
        {PLAN_LEVELS.map((level) => {
          const armed = state.planAlerts.armed[level];
          return (
            <div key={level} className={`plan-level ${armed ? "armed" : ""}`}>
              <span>{PLAN_LEVEL_LABEL[level]}</span>
              {armed ? (
                <button type="button" className="small-btn" onClick={() => setPlanAlerts({ armed: { [level]: false } })}>Pause</button>
              ) : (
                <button type="button" className="small-btn" onClick={() => rearmPlanLevel(level)}>Watch again</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

