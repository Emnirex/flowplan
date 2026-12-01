"use client";
import { useEffect, useMemo, useState } from "react";
import { fmtLev, fmtNum, type Inputs } from "@/lib/calc";
import { decodeSharePlan, encodeSharePlan, loadJournal, newPlanId, persistJournal, type SavedPlan, type ShareablePlan } from "@/lib/plan";

export default function PlanJournal({
  current, onLoad, reloadToken = 0,
}: {
  current: ShareablePlan;
  onLoad: (plan: ShareablePlan) => void;
  reloadToken?: number;
}) {
  const [plans, setPlans] = useState<SavedPlan[]>(() => (typeof window === "undefined" ? [] : loadJournal()));
  useEffect(() => {
    setPlans(loadJournal());
  }, [reloadToken]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const shareUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}${window.location.pathname}?plan=${encodeSharePlan(current)}`;
  }, [current]);

  const flash = (t: string) => {
    setMsg(t);
    window.setTimeout(() => setMsg((m) => (m === t ? null : m)), 2500);
  };

  const save = () => {
    const label = name.trim() || `${current.symbol} ${fmtLev(current.inputs.leverage)} ${current.inputs.side}`;
    const next: SavedPlan = { ...current, id: newPlanId(), name: label, savedAt: Date.now(), inputs: { ...current.inputs } };
    const list = [next, ...plans].slice(0, 40);
    persistJournal(list);
    setPlans(list);
    setName("");
    flash("Saved to this browser.");
  };

  const remove = (id: string) => {
    const list = plans.filter((p) => p.id !== id);
    persistJournal(list);
    setPlans(list);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      flash("Link copied.");
    } catch {
      flash("Couldn’t copy — select the link and copy it yourself.");
    }
  };

  const copySummary = async () => {
    const i = current.inputs;
    const text = `FlowPlan · ${current.symbol} ${i.side} ${fmtLev(i.leverage)}\nCollateral ${fmtNum(i.collateral)} USDT · move ${i.movePct}% · SL ${i.slPnlPct ?? "none"}% PnL · TP ${i.tpPnlPct ?? "none"}% PnL\n${shareUrl}`;
    try {
      await navigator.clipboard.writeText(text);
      flash("Summary copied.");
    } catch {
      flash("Couldn’t copy the summary.");
    }
  };

  return (
    <section className="panel journal-panel" aria-label="Saved plans and share">
      <div className="kicker">Plans <span>saved on this device · share with a link</span></div>
      <div className="journal-save">
        <input aria-label="Plan name" placeholder="Name this plan (optional)" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="small-btn accent" onClick={save}>Save plan</button>
        <button className="small-btn" onClick={copyLink}>Copy link</button>
        <button className="small-btn" onClick={copySummary}>Copy summary</button>
      </div>
      {msg && <div className="pxs">{msg}</div>}
      {plans.length === 0 ? (
        <p className="note">No saved plans yet. Save one to reopen it later in this browser, or copy a link to share the setup.</p>
      ) : (
        <ul className="journal-list">
          {plans.map((p) => (
            <li key={p.id}>
              <button className="journal-item" onClick={() => onLoad(p)}>
                <b>{p.name}</b>
                <span>{p.symbol} · {p.inputs.side} · {fmtLev(p.inputs.leverage)} · {fmtNum(p.inputs.collateral)} USDT</span>
                <em>{new Date(p.savedAt).toLocaleString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} Africa/Lagos</em>
              </button>
              <button className="small-btn danger" onClick={() => remove(p.id)} aria-label={`Delete ${p.name}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function planFromSearch(): ShareablePlan | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("plan");
  return raw ? decodeSharePlan(raw) : null;
}
