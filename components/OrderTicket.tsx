"use client";
import { useState } from "react";
import {
  DOCS, RULES, fmtLev, fmtNum, fmtPct, fmtPrice, fmtSigned,
  type Inputs, type Mode, type ModeResult, type RiskReward, type Side,
} from "@/lib/calc";
import { hertzflowTradeHref } from "@/lib/markets";
import NumInput from "./NumInput";
import Tip from "./Tip";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

const LMIN = RULES.minLeverage;
const LMAX = RULES.sliderMaxLeverage;
const levToPos = (l: number) => (Math.log(l / LMIN) / Math.log(LMAX / LMIN)) * 1000;
const posToLev = (p: number) => {
  const l = LMIN * Math.pow(LMAX / LMIN, p / 1000);
  return l < 10 ? Math.round(l * 10) / 10 : Math.round(l);
};
const LEV_MARKS = [1.1, 10, 20, 50, 95];

function Row({ k, v, hint, tone }: { k: string; v: string; hint?: string; tone?: "pos" | "neg" | "dim" }) {
  return (
    <div className="od-row">
      <span>{k}{hint ? <i>{hint}</i> : null}</span>
      <b className={tone === "pos" ? "pos-t" : tone === "neg" ? "neg-t" : tone === "dim" ? "dim-t" : ""}>{v}</b>
    </div>
  );
}

export default function OrderTicket({
  symbol, inp, set, moveMode, setMoveMode, target, setTarget, entry,
  targetPx, slPx, slMove, tpPx, tpMove, moveSigned,
  liqPx, planMode, setPlanMode, active, overBalance,
  suggestedCol, riskUsdt, setRiskUsdt, rr, saveMsg, onSave,
}: {
  symbol: string;
  inp: Inputs;
  set: <K extends keyof Inputs>(k: K, v: Inputs[K]) => void;
  moveMode: "pct" | "price";
  setMoveMode: (m: "pct" | "price") => void;
  target: number | null;
  setTarget: (n: number | null) => void;
  entry: number | null;
  targetPx: number | null;
  slPx: number | null;
  slMove: number | null;
  tpPx: number | null;
  tpMove: number | null;
  moveSigned: number;
  liqPx: number | null;
  planMode: Mode;
  setPlanMode: (m: Mode) => void;
  active: ModeResult;
  overBalance: boolean;
  suggestedCol: number | null;
  riskUsdt: number | null;
  setRiskUsdt: (n: number | null) => void;
  rr: RiskReward;
  saveMsg: string | null;
  onSave: () => void;
}) {
  const [tpslOn, setTpslOn] = useState(inp.slPnlPct != null || inp.tpPnlPct != null);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const trade = hertzflowTradeHref(symbol);
  const isLong = inp.side === "long";

  const toggleTpsl = (on: boolean) => {
    setTpslOn(on);
    if (!on) {
      set("slPnlPct", null);
      set("tpPnlPct", null);
    } else if (inp.slPnlPct == null) {
      set("slPnlPct", -50);
    }
  };

  const setSide = (side: Side) => set("side", side);
  const feeLabel = planMode === "normal"
    ? `${fmtSigned(-(active.openFee + active.closeFee))} USDT`
    : active.profitShare > 0
      ? `${fmtSigned(-active.profitShare)} USDT share`
      : "0.00 USDT (0% fees)";
  const tpPnl = inp.tpPnlPct != null ? (inp.collateral * inp.tpPnlPct) / 100 : active.netPnl;
  const slPnl = inp.slPnlPct != null ? (inp.collateral * inp.slPnlPct) / 100 : null;

  return (
    <aside className="ticket" aria-label="Plan ticket">
      <div className="ticket-sides sticky-sides" role="tablist" aria-label="Side">
        <button type="button" role="tab" className={`side-tab long ${isLong ? "on" : ""}`} aria-selected={isLong} onClick={() => setSide("long")}>Long</button>
        <button type="button" role="tab" className={`side-tab short ${!isLong ? "on" : ""}`} aria-selected={!isLong} onClick={() => setSide("short")}>Short</button>
      </div>

      <div className="ticket-subtabs" role="tablist" aria-label="Order type">
        <button type="button" className="on" role="tab" aria-selected>Market</button>
        <span className="ticket-subhint">Plans only — we never place trades</span>
      </div>

      <div className="ticket-field">
        <div className="field-label"><span>You&apos;re paying <Tip text="USDT you put up. Minimum 10 USDT. Position size = collateral × leverage." href={DOCS.positionMgmt + "#order-parameters"} /></span></div>
        <div className={`box ${overBalance ? "bad" : ""}`}>
          <NumInput ariaLabel="Collateral in USDT" value={inp.collateral} onChange={(x) => set("collateral", Math.max(0, x ?? 0))} />
          <span className="unit">USDT</span>
        </div>
        {overBalance && <div className="pxs warn-t">More than your connected wallet USDT balance.</div>}
      </div>

      <div className="ticket-field">
        <div className="field-label"><span>Mode</span></div>
        <div className="mode-pills" role="tablist" aria-label="Plan mode">
          <button type="button" className={planMode === "normal" ? "on" : ""} aria-selected={planMode === "normal"} onClick={() => setPlanMode("normal")}>Normal</button>
          <button type="button" className={`hyper ${planMode === "hyper" ? "on" : ""}`} aria-selected={planMode === "hyper"} onClick={() => setPlanMode("hyper")}>Hyper Lev</button>
        </div>
      </div>

      <div className="ticket-field">
        <div className="field-label">
          <span>Leverage <Tip text="Live HertzFlow markets show a 95x max. Defaults: Normal 1.1x–50x (docs example for majors), Hyper Lev 85x–95x (docs high-min example, capped at the live 95x). Edit both in How it works." href={DOCS.leverage} /></span>
          <span className="lev-pill">{fmtLev(inp.leverage)}</span>
        </div>
        <input
          className="lev-range"
          type="range" min={0} max={1000} step={1}
          aria-label="Leverage"
          value={levToPos(inp.leverage)}
          onChange={(e) => set("leverage", posToLev(Number(e.target.value)))}
        />
        <div className="lev-marks" aria-hidden="true">
          {LEV_MARKS.map((m) => (
            <button key={m} type="button" className={inp.leverage === m ? "on" : ""} style={{ left: `${levToPos(m) / 10}%` }} onClick={() => set("leverage", m)}>
              {fmtLev(m)}
            </button>
          ))}
        </div>
        <div className="pxs">Size {fmtNum(inp.collateral * inp.leverage, 0)} USDT</div>
      </div>

      <div className="ticket-field">
        <div className="field-label">
          <span>Expected move</span>
          <div className="seg tiny">
            <button type="button" className={moveMode === "pct" ? "on" : ""} onClick={() => setMoveMode("pct")}>%</button>
            <button type="button" className={moveMode === "price" ? "on" : ""} onClick={() => setMoveMode("price")}>Price</button>
          </div>
        </div>
        {moveMode === "pct" ? (
          <div className="box">
            <NumInput ariaLabel="Expected move percent" value={inp.movePct} onChange={(x) => set("movePct", x ?? 0)} />
            <span className="unit">%</span>
          </div>
        ) : (
          <div className="box">
            <NumInput ariaLabel="Target price" value={target} allowEmpty placeholder={entry ? fmtPrice(entry) : "price"} onChange={(x) => setTarget(x)} />
            <span className="unit">USD</span>
          </div>
        )}
        <div className="pxs">{targetPx ? `Target ${fmtPrice(targetPx)}` : "Set a move or a target price"} · {fmtPct(moveSigned * inp.leverage, 2)} est. PnL before costs</div>
      </div>

      <div className="ticket-field">
        <label className="switch tpsl-toggle">
          <input type="checkbox" checked={tpslOn} onChange={(e) => toggleTpsl(e.target.checked)} />
          Take profit / Stop loss
        </label>
        {tpslOn && (
          <div className="tpsl-grid">
            <div className="field">
              <div className="field-label"><span>TP <Tip text="Optional, as PnL % of collateral (max +2,500%). If your expected move goes past it, FlowPlan caps the exit at the TP." href={DOCS.positionMgmt + "#order-parameters"} /></span></div>
              <div className="box">
                <NumInput ariaLabel="Take profit PnL percent" value={inp.tpPnlPct} allowEmpty placeholder="none"
                  onChange={(x) => set("tpPnlPct", x == null ? null : Math.min(RULES.tpMax, Math.abs(x)))} />
                <span className="unit">% PnL</span>
              </div>
              <div className="pxs">{tpPx ? `${fmtPrice(tpPx)} · ${fmtPct(tpMove!, 2)}` : "optional"}</div>
            </div>
            <div className="field">
              <div className="field-label"><span>SL <Tip text="As PnL % of collateral. Normal: optional, ≥ −80%. Hyper Lev: required, between −80% and −30%. Leave empty for no SL (Normal only)." href={DOCS.slRules} /></span></div>
              <div className={`box ${active.checks.find((c) => c.id === "sl")?.level === "fail" ? "bad" : ""}`}>
                <NumInput ariaLabel="Stop loss PnL percent" value={inp.slPnlPct} allowEmpty placeholder="none"
                  onChange={(x) => set("slPnlPct", x == null ? null : -Math.abs(x))} />
                <span className="unit">% PnL</span>
              </div>
              <div className="pxs">{slPx ? `${fmtPrice(slPx)} · ${fmtPct(slMove!, 2)}` : slMove != null ? `${fmtPct(slMove, 2)} price` : "Hyper needs one"}</div>
            </div>
          </div>
        )}
      </div>

      <div className="ticket-field risk-mini">
        <div className="field-label">
          <span>Size from risk <Tip text="Sets your collateral so that if the stop loss is hit you lose about this much USDT (before fees). Formula: collateral = risk ÷ |SL %|." /></span>
          {rr.ratio != null ? <span className="rr-pill">{fmtNum(rr.ratio, 2)}R</span> : <span className="rr-pill warn">Needs SL</span>}
        </div>
        <div className="row-apply">
          <div className="box" style={{ flex: 1, minWidth: 0 }}>
            <NumInput ariaLabel="USDT to risk if stop loss hits" value={riskUsdt} allowEmpty placeholder="risk"
              onChange={(x) => setRiskUsdt(x == null ? null : Math.max(0, x))} />
            <span className="unit">USDT</span>
          </div>
          <button type="button" className="small-btn accent" disabled={suggestedCol == null} onClick={() => suggestedCol != null && set("collateral", Math.round(suggestedCol * 100) / 100)}>
            Apply {suggestedCol != null ? fmtNum(suggestedCol, 2) : "—"}
          </button>
        </div>
      </div>

      <div className="ticket-actions">
        <button type="button" className="btn-save" onClick={onSave}>Save plan</button>
        <a className="btn-open-hf" href={trade} {...ext}>Open on HertzFlow ↗</a>
        {saveMsg && <div className="pxs">{saveMsg}</div>}
        <p className="ticket-never">FlowPlan never places trades. This only saves the plan on this device.</p>
      </div>

      <div className="order-details">
        <button type="button" className="od-toggle" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((o) => !o)}>
          Order details <span>{detailsOpen ? "▾" : "▸"}</span>
        </button>
        {detailsOpen && (
          <div className="od-body">
            <Row k="Fees" hint={planMode === "normal" ? `${inp.normalFeeBps} bps each way` : "profit share on wins"} v={feeLabel} tone={planMode === "normal" || active.profitShare > 0 ? "neg" : undefined} />
            <Row k="Liq. Price" hint="approx. 1 / lev" v={liqPx != null ? `$${fmtPrice(liqPx)}` : "—"} />
            <Row k="Slippage" v="Not modelled" tone="dim" />
            <Row k="Collateral" v={`${fmtNum(inp.collateral)} USDT`} />
            <Row k="Network fee" v="Not modelled (BNB Chain gas)" tone="dim" />
            <Row k="Leverage" v={fmtLev(inp.leverage)} />
            <Row k="Entry Price" v={entry != null ? `$${fmtPrice(entry)}` : "—"} />
            <Row k="PnL at TP" hint={inp.tpPnlPct == null ? "at expected move" : "target"} v={fmtSigned(tpPnl) + " USDT"} tone={tpPnl >= 0 ? "pos" : "neg"} />
            <Row k="PnL at SL" v={slPnl != null ? fmtSigned(slPnl) + " USDT" : "No SL"} tone={slPnl != null ? "neg" : "dim"} />
            <Row k="R:R" hint={rr.ratio != null ? (rr.rewardSource === "tp" ? "to TP" : "to expected move") : undefined} v={rr.ratio != null ? fmtNum(rr.ratio, 2) : "Needs a stop"} />
            <p className="od-note">Figures for <b>{planMode === "normal" ? "Normal" : "Hyper Lev"}</b>. Compare both modes in Plan results. Funding uses your 1H rate input, not a live HertzFlow feed.</p>
          </div>
        )}
      </div>
    </aside>
  );
}
