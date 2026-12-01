"use client";
import {
  DOCS, PROFIT_TIERS, RULES, fmtLev, fmtNum, fmtPct, fmtPrice, fmtSigned,
  type Check, type Inputs, type ModeResult, type RiskReward, type Verdict,
} from "@/lib/calc";
import { hertzflowTradeHref } from "@/lib/markets";
import Tip from "./Tip";
import Tick from "./Tick";
import PayoffChart from "./PayoffChart";
import type { PayoffPoint } from "@/lib/calc";
import type { Side } from "@/lib/calc";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;


export function ResultsStrip({
  v, exitNote, tpNormal, tpHyper, slNormal, slHyper, liqPx, rr, tpIsMove,
}: {
  v: Verdict;
  exitNote?: string | null;
  tpNormal: ModeResult;
  tpHyper: ModeResult;
  slNormal: ModeResult | null;
  slHyper: ModeResult | null;
  liqPx: number | null;
  rr: RiskReward;
  tpIsMove: boolean;
}) {
  const tpLabel = tpIsMove ? "PnL at move" : "PnL at TP";
  const cell = (label: string, value: string, tone?: "pos" | "neg" | "dim") => (
    <div className="rs-cell">
      <span>{label}</span>
      <b className={tone === "pos" ? "pos-t" : tone === "neg" ? "neg-t" : tone === "dim" ? "dim-t" : ""}>{value}</b>
    </div>
  );
  const pnl = (r: ModeResult | null) => {
    if (!r) return { text: "—", tone: "dim" as const };
    return { text: `${fmtSigned(r.netPnl)} USDT`, tone: (r.netPnl >= 0 ? "pos" : "neg") as "pos" | "neg" };
  };
  const nTp = pnl(tpNormal);
  const hTp = pnl(tpHyper);
  const nSl = pnl(slNormal);
  const hSl = pnl(slHyper);
  return (
    <div className="results-strip" aria-label="Plan results summary">
      <div className={`rs-verdict ${v.hyperBlocked && v.winner === "hyper" ? "blocked" : ""}`}>
        <strong>{v.headline}</strong>
        <span>{v.reason}</span>
        {exitNote ? <span>{exitNote}</span> : null}
      </div>
      <div className="rs-grid">
        {cell(`${tpLabel} · Normal`, nTp.text, nTp.tone)}
        {cell(`${tpLabel} · Hyper`, hTp.text, hTp.tone)}
        {cell("PnL at SL · Normal", nSl.text, nSl.tone)}
        {cell("PnL at SL · Hyper", hSl.text, hSl.tone)}
        {cell("Liq. price", liqPx != null ? `$${fmtPrice(liqPx)}` : "—")}
        {cell("R:R", rr.ratio != null ? `${fmtNum(rr.ratio, 2)}R${rr.rewardSource === "tp" ? " to TP" : " to move"}` : "Needs SL", rr.ratio == null ? "dim" : undefined)}
      </div>
    </div>
  );
}

function ModeCard({ r, inp, winner, curTier }: { r: ModeResult; inp: Inputs; winner: Verdict["winner"]; curTier: number }) {
  const isN = r.mode === "normal";
  const best = winner === r.mode;
  return (
    <article className={`panel card ${best ? "winner" : ""}`} aria-label={`${isN ? "Normal" : "Hyper Lev"} mode results`}>
      <div className="card-head">
        <div>
          <h3>{isN ? "Normal" : "Hyper Lev"}</h3>
          <div className="mode-sub">
            {isN ? "Open/close fees · optional SL · limits allowed" : "0% fees · profit share · market only"}
          </div>
        </div>
        <span className={`chip ${best ? "best" : "alt"}`}>{winner === "tie" ? "Same net" : best ? "Better net" : "Lower net"}</span>
      </div>
      <div>
        <div className="row">
          <div className="k">Position size<small>{fmtNum(inp.collateral)} USDT × {fmtLev(inp.leverage)}</small></div>
          <div className="v">{fmtNum(r.size)} USDT</div>
        </div>
        {isN ? (
          <div className="row">
            <div className="k">Open + close fees <Tip text={`Normal mode charges an open fee and a close fee of 4–6 bps of position size each (varies by market). You set ${inp.normalFeeBps} bps in How it works.`} href={DOCS.hyperLev + "#key-differences-vs.-normal-mode"} />
              <small>{inp.normalFeeBps} bps each (docs 4–6 bps)</small></div>
            <div className="v neg-t">{fmtSigned(-r.fees)} USDT<small>{fmtNum(r.openFee)} + {fmtNum(r.closeFee)}</small></div>
          </div>
        ) : (
          <div className="row">
            <div className="k">Profit share <Tip text="On a profitable close Hyper Lev keeps a share of your gross directional PnL. The higher your ROI on collateral, the more you keep. No share is taken on losses." href={DOCS.profitTiers} />
              <small>{fmtNum(r.roiGrossPct)}% ROI · you keep {fmtNum(r.keepPct ?? 0, 1)}% ({PROFIT_TIERS[curTier].label.split(":")[0]} tier)</small></div>
            <div className={`v ${r.profitShare > 0 ? "neg-t" : ""}`}>{fmtSigned(-r.profitShare)} USDT
              <small>{r.grossPnl > 0 ? `keep ${fmtNum(r.grossPnl - r.profitShare)} of ${fmtNum(r.grossPnl)} gross` : "no share on a loss"}</small></div>
          </div>
        )}
        <div className="row">
          <div className="k">Funding / borrow <Tip text="Hourly holding fees apply in both modes. Use the live 1h net rate from the HertzFlow trade panel. Negative = you pay." href={DOCS.fees} />
            <small>{fmtSigned(inp.fundingRatePctPerHour, 4)}%/h × {fmtNum(inp.holdHours, inp.holdHours % 1 ? 1 : 0)}h</small></div>
          <div className={`v ${r.funding < 0 ? "neg-t" : r.funding > 0 ? "pos-t" : ""}`}>{fmtSigned(r.funding)} USDT</div>
        </div>
        {isN ? (
          <div className="row">
            <div className="k">Gross directional PnL<small>{fmtPct(r.effectiveMovePct, 3)} × {fmtNum(r.size, 0)} notional</small></div>
            <div className={`v ${r.grossPnl >= 0 ? "pos-t" : "neg-t"}`}>{fmtSigned(r.grossPnl)} USDT</div>
          </div>
        ) : (
          <div className="row">
            <div className="k">Open + close fees<small>documented 0%</small></div>
            <div className="v">0.00 USDT</div>
          </div>
        )}
        {isN && inp.rebateEnabled && (
          <div className="row">
            <div className="k">Loss rebate <Tip text="Only if you opened on the weaker side of OI skew. Accrues collateral × market factor (up to 20%) and only pays on a losing close, never past break-even." href={DOCS.lossRebate} />
              <small>{inp.rebateFactorPct}% × {fmtNum(inp.collateral)} collateral · losing close only</small></div>
            <div className="v pos-t">{fmtSigned(r.rebate)} USDT</div>
          </div>
        )}
        {r.liquidationFee > 0 && (
          <div className="row">
            <div className="k">Liquidation fee<small>20 bps of size</small></div>
            <div className="v neg-t">{fmtSigned(-r.liquidationFee)} USDT</div>
          </div>
        )}
        {!isN && (
          <div className="row">
            <div className="k">Gross directional PnL<small>{fmtPct(r.effectiveMovePct, 3)} × {fmtNum(r.size, 0)} notional</small></div>
            <div className={`v ${r.grossPnl >= 0 ? "pos-t" : "neg-t"}`}>{fmtSigned(r.grossPnl)} USDT</div>
          </div>
        )}
      </div>
      <div className={`net ${r.netPnl >= 0 ? "pos" : "neg"}`}>
        <div className="k">Net PnL</div>
        <div>
          <div className="amt">{fmtSigned(r.netPnl)}</div>
          <div className="roi">{fmtPct(r.roiNetPct)} ROI on collateral · USDT</div>
        </div>
      </div>
      <div className="checks">
        {r.checks.map((c: Check) => (
          <div className="check" key={c.id}>
            <Tick level={c.level} />
            <span><b>{c.title}</b> — {c.detail}</span>
          </div>
        ))}
      </div>
    </article>
  );
}

export default function PlanResults({
  symbol, inp, size, normal, hyper, v, exitNote, curTier,
  payoff, entry, slPx, tpPx, liqPx, targetPx, slMove, slNormal, slHyper, liqDist,
  tpNormal, tpHyper, rr, tpIsMove,
}: {
  symbol: string;
  inp: Inputs;
  size: number;
  normal: ModeResult;
  hyper: ModeResult;
  v: Verdict;
  exitNote: string | null;
  curTier: number;
  payoff: PayoffPoint[];
  entry: number | null;
  slPx: number | null;
  tpPx: number | null;
  liqPx: number | null;
  targetPx: number | null;
  slMove: number | null;
  slNormal: ModeResult | null;
  slHyper: ModeResult | null;
  liqDist: number;
  tpNormal: ModeResult;
  tpHyper: ModeResult;
  rr: RiskReward;
  tpIsMove: boolean;
}) {
  const winner = v.winner;
  const trade = hertzflowTradeHref(symbol);
  return (
    <div className="dock-results">
      <ResultsStrip
        v={v}
        exitNote={exitNote}
        tpNormal={tpNormal}
        tpHyper={tpHyper}
        slNormal={slNormal}
        slHyper={slHyper}
        liqPx={liqPx}
        rr={rr}
        tpIsMove={tpIsMove}
      />
      <section className={`panel verdict ${v.hyperBlocked && winner === "hyper" ? "blocked" : ""}`} aria-label="Verdict">
        <div className="badge">{v.hyperBlocked && winner === "hyper" ? "Check rules" : winner === "tie" ? "Tie" : "Better choice"}</div>
        <div>
          <h2>{v.headline}</h2>
          <p>{v.reason}{v.hyperBlocked && winner === "hyper" ? " Fix the failed Hyper Lev rule below before you can use it." : ""}</p>
          {exitNote && <p>{exitNote}</p>}
        </div>
        <a className="open-cta" href={trade} {...ext}>Open this trade on HertzFlow →</a>
      </section>
      <div className="cards">
        <ModeCard r={normal} inp={inp} winner={winner} curTier={curTier} />
        <ModeCard r={hyper} inp={inp} winner={winner} curTier={curTier} />
      </div>
      <PayoffChart points={payoff} entry={entry} sl={slPx} tp={tpPx} liq={liqPx} target={targetPx} side={inp.side as Side} />
      <section className="panel strip" aria-label="Stop loss and liquidation">
        <div className="kicker">If your stop loss is hit {slMove != null && <span>{fmtPct(inp.slPnlPct ?? 0, 0)} PnL · price {fmtPct(slMove)}</span>}</div>
        {slNormal && slHyper ? (
          <div className="sl-grid">
            <div className="sl-cell">
              <div className="t">Normal</div>
              <div className="a neg-t">{fmtSigned(slNormal.netPnl)} USDT</div>
              <div className="s">{fmtSigned(slNormal.grossPnl)} loss {fmtSigned(-slNormal.fees)} fees {fmtSigned(slNormal.funding)} funding · {fmtPct(slNormal.roiNetPct, 1)}</div>
            </div>
            <div className="sl-cell">
              <div className="t">Hyper Lev</div>
              <div className="a neg-t">{fmtSigned(slHyper.netPnl)} USDT</div>
              <div className="s">{fmtSigned(slHyper.grossPnl)} loss, no profit share, 0 fees {fmtSigned(slHyper.funding)} funding · {fmtPct(slHyper.roiNetPct, 1)}</div>
            </div>
          </div>
        ) : <p className="note">Set a stop loss to see this scenario.</p>}
        <p>Hyper Lev charges nothing extra on a losing close (docs: “no profit-share fee applies on losing trades”). SL closes as a market order, so real fills can differ.</p>
        <div className="liq" style={{ marginTop: 14 }}>
          <div>
            <div className="kicker">Rough liquidation distance <Tip text="Approximate only: 1 / leverage. Excludes maintenance margin and fees." href={DOCS.liquidation} /></div>
            <div className="big">~ {fmtNum(liqDist, 1)}% {inp.side === "long" ? "below" : "above"} entry {liqPx ? <>· <b>{fmtPrice(liqPx)}</b></> : null}</div>
            <p>Approx. 1 / leverage for a {inp.side}. Excludes maintenance margin, fees and the 20 bps liquidation fee ({fmtNum((size * RULES.liquidationFeeBps) / 10000)} USDT on this size).</p>
          </div>
          <div>
            <div className="gauge" aria-hidden="true">
              <div className="gtrack" />
              <div className="gmark" style={{ left: `${Math.min(100, Math.max(0, (liqDist / 20) * 100))}%` }} />
            </div>
            <div className="gauge-scale"><span>liq</span><span>0%</span><span>10%</span><span>20%+ room</span></div>
          </div>
        </div>
      </section>
    </div>
  );
}
