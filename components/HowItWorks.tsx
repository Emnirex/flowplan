"use client";
import {
  DEFAULT_INPUTS, DOCS, PROFIT_TIERS, fmtLev, fmtNum, fmtPct, fmtSigned,
  type Inputs, type ModeResult,
} from "@/lib/calc";
import NumInput from "./NumInput";
import Tip from "./Tip";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

export default function HowItWorks({
  inp, set, setInp, setMoveMode, setTarget, size, normal, hyper, curTier,
}: {
  inp: Inputs;
  set: <K extends keyof Inputs>(k: K, v: Inputs[K]) => void;
  setInp: (v: Inputs) => void;
  setMoveMode: (m: "pct" | "price") => void;
  setTarget: (n: number | null) => void;
  size: number;
  normal: ModeResult;
  hyper: ModeResult;
  curTier: number;
}) {
  return (
    <div className="dock-howto">
      <section className="panel" aria-label="Plan settings">
        <div className="kicker">Settings <span>fees, funding, leverage ranges — market-specific</span></div>
        <div className="grid howto-grid">
          <div className="field">
            <div className="field-label"><span>Hold time</span></div>
            <div className="box">
              <NumInput ariaLabel="Hold time in hours" value={inp.holdHours} onChange={(x) => set("holdHours", Math.max(0, x ?? 0))} />
              <span className="unit">hours</span>
            </div>
            <div className="pxs">for the funding estimate</div>
          </div>
          <div className="field">
            <div className="field-label"><span>1H net rate <Tip text="Hourly holding fee. Use the live 1h net rate from the HertzFlow trade panel. Negative = you pay. The default is illustrative, not a live feed." href={DOCS.fees} /></span></div>
            <div className="box">
              <NumInput ariaLabel="Funding rate percent per hour" value={inp.fundingRatePctPerHour} onChange={(x) => set("fundingRatePctPerHour", x ?? 0)} />
              <span className="unit">%/h</span>
            </div>
            <div className="pxs">{inp.fundingRatePctPerHour === DEFAULT_INPUTS.fundingRatePctPerHour ? "illustrative default — replace with the live HertzFlow rate" : "your input"}</div>
          </div>
          <div className="field">
            <div className="field-label"><span>Normal fee, each way</span><span className="hint">4–6</span></div>
            <div className="box"><NumInput ariaLabel="Normal fee bps" value={inp.normalFeeBps} onChange={(x) => set("normalFeeBps", Math.max(0, x ?? 0))} /><span className="unit">bps</span></div>
          </div>
          <div className="field">
            <div className="field-label"><span>Hyper min size</span><span className="hint">market-specific</span></div>
            <div className="box"><NumInput ariaLabel="Hyper Lev minimum size" value={inp.hyperMinSize} onChange={(x) => set("hyperMinSize", Math.max(0, x ?? 0))} /><span className="unit">USDT</span></div>
          </div>
          <div className="field">
            <div className="field-label"><span>Hyper lev min</span></div>
            <div className="box"><NumInput ariaLabel="Hyper Lev min leverage" value={inp.hyperMinLeverage} onChange={(x) => set("hyperMinLeverage", Math.max(1, x ?? 1))} /><span className="unit">x</span></div>
          </div>
          <div className="field">
            <div className="field-label"><span>Hyper lev max</span></div>
            <div className="box"><NumInput ariaLabel="Hyper Lev max leverage" value={inp.hyperMaxLeverage} onChange={(x) => set("hyperMaxLeverage", Math.max(1, x ?? 1))} /><span className="unit">x</span></div>
          </div>
          <div className="field">
            <div className="field-label"><span>Normal lev max</span></div>
            <div className="box"><NumInput ariaLabel="Normal max leverage" value={inp.normalMaxLeverage} onChange={(x) => set("normalMaxLeverage", Math.max(1.1, x ?? 1.1))} /><span className="unit">x</span></div>
          </div>
          <div className="field">
            <label className="switch" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={inp.rebateEnabled} onChange={(e) => set("rebateEnabled", e.target.checked)} />
              Loss rebate <Tip text="Normal only. Turn on if you open on the weaker side of OI skew. Enter the market's rebate factor (0–20%)." href={DOCS.lossRebate} />
            </label>
            <div className="box" style={{ opacity: inp.rebateEnabled ? 1 : 0.5 }}>
              <NumInput ariaLabel="Loss rebate factor percent" value={inp.rebateFactorPct} onChange={(x) => set("rebateFactorPct", Math.min(20, Math.max(0, x ?? 0)))} /><span className="unit">% factor</span>
            </div>
          </div>
        </div>
        <button type="button" className="small-btn" style={{ marginTop: 10 }} onClick={() => { setInp(DEFAULT_INPUTS); setMoveMode("pct"); setTarget(null); }}>Reset to example</button>
        <p className="note">Same market-order inputs in both modes. Hyper Lev is market-only; Normal also allows limits. FlowPlan never places trades.</p>
      </section>

      <section className="panel explain" aria-label="How the numbers work">
        <div className="kicker">How the numbers work, step by step</div>
        <div className="math">
          <div className="math-row"><span>Position</span><b>{fmtNum(inp.collateral, inp.collateral % 1 ? 2 : 0)} × {fmtLev(inp.leverage)} = {fmtNum(size, 0)} USDT</b></div>
          <div className="math-row"><span>Gross PnL</span><b>{fmtNum(size, 0)} × {fmtPct(hyper.effectiveMovePct, 3)} = {fmtSigned(hyper.grossPnl)}</b></div>
          <div className="math-row"><span>ROI</span><b>{fmtSigned(hyper.grossPnl)} / {fmtNum(inp.collateral, 0)} = {fmtPct(hyper.roiGrossPct)} → keep {fmtNum(hyper.keepPct ?? 0, 1)}%</b></div>
        </div>
        <div className="formula">
          Size = {fmtNum(inp.collateral)} × {fmtLev(inp.leverage)} = <b>{fmtNum(size)}</b> USDT<br />
          Gross PnL = size × move = {fmtNum(size)} × {fmtPct(hyper.effectiveMovePct, 4)} = <b>{fmtSigned(hyper.grossPnl)}</b><br />
          Funding = size × rate × hours = {fmtNum(size)} × {fmtSigned(inp.fundingRatePctPerHour, 4)}% × {inp.holdHours} = <b>{fmtSigned(normal.funding)}</b><br />
          <b>Normal</b> net = gross − open fee − close fee + funding = {fmtSigned(normal.grossPnl)} − {fmtNum(normal.openFee)} − {fmtNum(normal.closeFee)} {fmtSigned(normal.funding)} = <b>{fmtSigned(normal.netPnl)}</b><br />
          <b>Hyper Lev</b> ROI = gross / collateral = {fmtPct(hyper.roiGrossPct)} → keep {fmtNum(hyper.keepPct ?? 0, 2)}%; share = {hyper.grossPnl > 0 ? `${fmtNum(hyper.grossPnl)} × ${fmtNum(100 - (hyper.keepPct ?? 0), 2)}%` : "0 (loss)"} = <b>{fmtNum(hyper.profitShare)}</b><br />
          <b>Hyper Lev</b> net = gross − share + funding = {fmtSigned(hyper.grossPnl)} − {fmtNum(hyper.profitShare)} {fmtSigned(hyper.funding)} = <b>{fmtSigned(hyper.netPnl)}</b>
        </div>
        <h4>Hyper Lev profit-sharing tiers <a className="doclink" href={DOCS.profitTiers} {...ext} style={{ fontSize: 11 }}>docs ↗</a></h4>
        <table>
          <thead><tr><th>ROI % at close</th><th>You keep</th></tr></thead>
          <tbody>
            {PROFIT_TIERS.map((t, i) => (
              <tr key={t.label} className={i === curTier ? "cur" : ""}>
                <td>{t.label.split(":")[0]}</td>
                <td className="m">{t.label.split(": ")[1] ?? t.label}{i === curTier ? `  ← you: ${fmtNum(hyper.keepPct ?? 0, 1)}%` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note" style={{ marginTop: 10 }}>Profit share is on gross directional PnL before fees; funding, borrow and price impact settle separately. Price impact (settled at close) and slippage are not modelled.</p>
        <h4>Glossary</h4>
        <div className="glossary">
          <div><b>Normal mode</b> — pays 4–6 bps open + close fees; market &amp; limit orders; optional SL. <a className="doclink" href={DOCS.hyperLev} {...ext}>↗</a></div>
          <div><b>Hyper Lev</b> — 0% open/close fees, tiered profit share on wins, nothing extra on losses. <a className="doclink" href={DOCS.hyperLev} {...ext}>↗</a></div>
          <div><b>ROI</b> — PnL as % of your collateral (not of position size). <a className="doclink" href={DOCS.profitTiers} {...ext}>↗</a></div>
          <div><b>Funding / borrow</b> — hourly holding fees, charged in both modes. <a className="doclink" href={DOCS.fees} {...ext}>↗</a></div>
          <div><b>Loss rebate</b> — Normal only, weaker OI side, collateral × factor (≤ 20%) on a losing close. <a className="doclink" href={DOCS.lossRebate} {...ext}>↗</a></div>
          <div><b>Liquidation</b> — auto-close near ~1/leverage against you; 20 bps fee. <a className="doclink" href={DOCS.liquidation} {...ext}>↗</a></div>
          <div><b>Oracle price</b> — HertzFlow’s mark price feed used for entry and exit. <a className="doclink" href={DOCS.oracleApi} {...ext}>↗</a></div>
          <div><b>RFQ perps</b> — HertzFlow perpetuals on BNB Chain with USDT collateral. <a className="doclink" href={DOCS.home} {...ext}>↗</a></div>
        </div>
      </section>
    </div>
  );
}
