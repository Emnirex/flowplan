"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_INPUTS, DOCS, approxLiqDistancePct, approxLiqPrice, collateralFromRisk, compare,
  computeMode, fmtNum, fmtPct, fmtPrice, fmtSigned, movePctToPrice, payoffSeries, pnlPctToMovePct, riskReward,
  targetToMovePct, tierIndexForRoi, type Inputs, type Mode,
} from "@/lib/calc";
import { DEFAULT_MARKET, filterTradedPrices, type CandleInterval, type MarketQuote } from "@/lib/markets";
import { BSC_CHAIN_ID, shortAddr } from "@/lib/wallet";
import { savePlanToJournal, type ShareablePlan } from "@/lib/plan";
import { useWallet } from "./useWallet";
import ChartSection from "./ChartSection";
import SavedAnalyses from "./SavedAnalyses";
import type { Candle } from "./PriceChart";
import PlanJournal, { planFromSearch } from "./PlanJournal";
import HertzAI from "./HertzAI";
import MarketTicker from "./MarketTicker";
import MarketHeader from "./MarketHeader";
import OrderTicket from "./OrderTicket";
import PlanResults, { ResultsStrip } from "./PlanResults";
import HowItWorks from "./HowItWorks";
import AlertsPanel, { AlertsButton, AlertToasts } from "./AlertsPanel";
import { useMarketAlerts } from "./useMarketAlerts";
import type { AiPlanContext } from "@/lib/ai";
import type { PlanSnapshot } from "@/lib/alerts";

const HERTZFLOW = DOCS.app;
const DOCS_HOME = DOCS.home;
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

type DockTab = "results" | "plans" | "analyses" | "alerts" | "howto";

function fmtLagos(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);
  return `${date}, ${time} Africa/Lagos`;
}

function Logo({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="logo" src="/flowplan-logo.png" alt="FlowPlan logo" width={size} height={size} />;
}

export default function Planner() {
  const wallet = useWallet();
  const [walletOpen, setWalletOpen] = useState(false);

  /* ---------- prices ---------- */
  const [prices, setPrices] = useState<MarketQuote[]>([]);
  const [priceErr, setPriceErr] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [symbol, setSymbol] = useState<string>(DEFAULT_MARKET);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");

  const loadPrices = useCallback(async () => {
    try {
      const r = await fetch("/api/prices", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !Array.isArray(j.prices)) throw new Error(j?.error || `HTTP ${r.status}`);
      setPrices(filterTradedPrices(j.prices));
      setStale(Boolean(j.stale));
      setPriceErr(null);
    } catch (e) {
      setPriceErr((e as Error).message || "Oracle unavailable");
    }
  }, []);
  useEffect(() => {
    loadPrices();
    const t = setInterval(loadPrices, 15_000);
    return () => clearInterval(t);
  }, [loadPrices]);

  const row = prices.find((p) => p.symbol === symbol) ?? null;
  const entry = row?.price ?? null;

  /* ---------- inputs ---------- */
  const [inp, setInp] = useState<Inputs>(DEFAULT_INPUTS);
  const set = <K extends keyof Inputs>(k: K, v: Inputs[K]) => setInp((p) => ({ ...p, [k]: v }));
  const [moveMode, setMoveMode] = useState<"pct" | "price">("pct");
  const [target, setTarget] = useState<number | null>(null);
  const [riskUsdt, setRiskUsdt] = useState<number | null>(50);
  const [tf, setTf] = useState<CandleInterval>("1h");
  const [planMode, setPlanMode] = useState<Mode>("normal");
  const [dock, setDock] = useState<DockTab>("results");
  const [journalRev, setJournalRev] = useState(0);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [aiSignal, setAiSignal] = useState(0);
  const hydrated = useRef(false);
  const dockRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const plan = planFromSearch();
    if (!plan) return;
    setSymbol(plan.symbol);
    setInp({ ...DEFAULT_INPUTS, ...plan.inputs });
    setMoveMode(plan.moveMode);
    setTarget(plan.target);
  }, []);

  useEffect(() => {
    if (moveMode === "price" && entry && target == null) setTarget(Number(movePctToPrice(entry, inp.movePct, inp.side).toPrecision(8)));
  }, [moveMode, entry, target, inp.movePct, inp.side]);
  useEffect(() => { setTarget(null); }, [symbol]);

  const effInputs: Inputs = useMemo(() => {
    if (moveMode === "price" && entry && target != null) return { ...inp, movePct: targetToMovePct(entry, target, inp.side) };
    return inp;
  }, [inp, moveMode, entry, target]);

  const res = useMemo(() => compare(effInputs), [effInputs]);
  const { normal, hyper, verdict: v, slNormal, slHyper } = res;
  const size = normal.size;
  const active = planMode === "hyper" ? hyper : normal;

  const moveSigned = effInputs.movePct;
  const targetPx = entry ? movePctToPrice(entry, moveSigned, inp.side) : null;
  const slMove = inp.slPnlPct != null ? pnlPctToMovePct(inp.slPnlPct, inp.leverage) : null;
  const slPx = entry && slMove != null ? movePctToPrice(entry, slMove, inp.side) : null;
  const tpMove = inp.tpPnlPct != null ? pnlPctToMovePct(inp.tpPnlPct, inp.leverage) : null;
  const tpPx = entry && tpMove != null ? movePctToPrice(entry, tpMove, inp.side) : null;
  const liqDist = approxLiqDistancePct(inp.leverage);
  const liqPx = entry ? approxLiqPrice(entry, inp.leverage, inp.side) : null;
  const overBalance = wallet.usdt != null && inp.collateral > wallet.usdt;
  const curTier = tierIndexForRoi(hyper.roiGrossPct);
  const wrongChain = wallet.status === "connected" && wallet.chainId != null && wallet.chainId !== BSC_CHAIN_ID;

  const rr = useMemo(() => riskReward(effInputs, entry), [effInputs, entry]);
  const suggestedCol = riskUsdt != null && inp.slPnlPct != null ? collateralFromRisk(riskUsdt, inp.slPnlPct) : null;
  const payoff = useMemo(() => (entry ? payoffSeries(effInputs, entry) : []), [effInputs, entry]);

  const shareable: ShareablePlan = useMemo(
    () => ({ symbol, inputs: effInputs, moveMode, target }),
    [symbol, effInputs, moveMode, target],
  );

  const aiPlan: AiPlanContext = useMemo(() => ({
    symbol,
    side: inp.side,
    leverage: inp.leverage,
    collateral: inp.collateral,
    entry,
    movePct: moveSigned,
    slPnlPct: inp.slPnlPct,
    tpPnlPct: inp.tpPnlPct,
    slPrice: slPx,
    tpPrice: tpPx,
    liqPrice: liqPx,
    targetPrice: targetPx,
    size,
    riskReward: rr.ratio,
    normalNet: normal.netPnl,
    hyperNet: hyper.netPnl,
  }), [symbol, inp.side, inp.leverage, inp.collateral, entry, moveSigned, inp.slPnlPct, inp.tpPnlPct, slPx, tpPx, liqPx, targetPx, size, rr.ratio, normal.netPnl, hyper.netPnl]);

  const alertPlan: PlanSnapshot = useMemo(
    () => ({ symbol, levels: { entry, tp: tpPx, sl: slPx, liq: liqPx } }),
    [symbol, entry, tpPx, slPx, liqPx],
  );
  const alerts = useMarketAlerts(prices, alertPlan);

  const exitNote =
    normal.exitReason === "tp" ? `Your expected move reaches your TP, so the exit is capped at +${fmtNum(inp.tpPnlPct ?? 0, 2)}% PnL.`
    : normal.exitReason === "sl" ? `Your expected move hits your SL first, so the exit is capped at ${fmtNum(inp.slPnlPct ?? 0, 0)}% PnL.`
    : normal.exitReason === "liquidation" ? "This move would liquidate the position (loss ≥ collateral) before you exit. A 20 bps liquidation fee applies."
    : null;

  /* ---------- candles ---------- */
  const [candles, setCandles] = useState<Candle[]>([]);
  const [candleSrc, setCandleSrc] = useState<string | null>(null);
  const [candleErr, setCandleErr] = useState<string | null>(null);
  const [candleLoading, setCandleLoading] = useState(true);
  const [candleStale, setCandleStale] = useState(false);
  const [chg, setChg] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setCandleLoading(true);
    fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}&interval=${tf}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !Array.isArray(j.candles)) throw new Error(j?.error || `HTTP ${r.status}`);
        if (cancelled) return;
        setCandles(j.candles);
        setCandleSrc(typeof j.source === "string" ? j.source : null);
        setChg(typeof j.change24hPct === "number" ? j.change24hPct : null);
        setCandleErr(null);
        setCandleStale(Boolean(j.stale));
      })
      .catch((e) => {
        if (!cancelled) {
          setCandleErr((e as Error).message || "Candles unavailable");
          setCandles([]);
        }
      })
      .finally(() => { if (!cancelled) setCandleLoading(false); });
    return () => { cancelled = true; };
  }, [symbol, tf]);

  const goDock = (tab: DockTab) => {
    setDock(tab);
    if (tab !== "alerts" && typeof window !== "undefined" && window.matchMedia("(max-width: 1020px)").matches) {
      requestAnimationFrame(() => dockRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  };

  const loadPlan = (plan: ShareablePlan) => {
    setSymbol(plan.symbol);
    setInp({ ...DEFAULT_INPUTS, ...plan.inputs });
    setMoveMode(plan.moveMode);
    setTarget(plan.target);
    goDock("results");
  };

  const savePlan = () => {
    savePlanToJournal(shareable);
    setJournalRev((n) => n + 1);
    setSaveMsg("Saved to this browser.");
    window.setTimeout(() => setSaveMsg((m) => (m === "Saved to this browser." ? null : m)), 2500);
    goDock("plans");
  };

  const fundingLabel = `${fmtSigned(inp.fundingRatePctPerHour, 4)}%/h`;
  const liveState: "ok" | "err" | "load" = priceErr && !prices.length ? "err" : !prices.length ? "load" : stale || priceErr ? "err" : "ok";
  const liveText = liveState === "load" ? "Connecting" : liveState === "err" ? (prices.length ? "Stale" : "Offline") : "Online";

  const tpIsMove = tpMove == null;
  const tpNormal = useMemo(
    () => (tpMove == null ? normal : computeMode(effInputs, "normal", tpMove)),
    [effInputs, tpMove, normal],
  );
  const tpHyper = useMemo(
    () => (tpMove == null ? hyper : computeMode(effInputs, "hyper", tpMove)),
    [effInputs, tpMove, hyper],
  );
  const stripProps = { v, exitNote, tpNormal, tpHyper, slNormal: slNormal ?? null, slHyper: slHyper ?? null, liqPx, rr, tpIsMove };

  const change24 = row?.change24hPct ?? chg;

  return (
    <div className="shell pro-shell">
      <header className="hdr pro-hdr">
        <div className="brand">
          <Logo size={28} />
          <div className="wordmark">FlowPlan</div>
          <span className="community-badge">Community tool</span>
        </div>
        <nav className="pro-nav" aria-label="FlowPlan">
          <button type="button" className={dock === "results" ? "on" : ""} onClick={() => goDock("results")}>Plan</button>
          <button type="button" className={dock === "plans" ? "on" : ""} onClick={() => goDock("plans")}>Journal</button>
          <button type="button" className={dock === "alerts" ? "on" : ""} onClick={() => goDock("alerts")}>Alerts</button>
          <button type="button" onClick={() => setAiSignal((n) => n + 1)}>Hertz AI</button>
          <a href={DOCS_HOME} {...ext}>Docs</a>
        </nav>
        <div className="head-right">
          <AlertsButton count={alerts.armedCount} open={alerts.open} onClick={alerts.toggle} />
          <div className="wallet-menu">
            {wallet.status === "connected" && wallet.address ? (
              <button className="btn-wallet" onClick={() => setWalletOpen((o) => !o)} aria-expanded={walletOpen}>
                <span className="dot" style={wrongChain ? { background: "var(--warn)", boxShadow: "none" } : undefined} />
                <span className="addr">{shortAddr(wallet.address)}</span>
              </button>
            ) : wallet.status === "no-wallet" ? (
              <a className="btn-wallet" href="https://rabby.io/" {...ext} title="No browser wallet found. Install Rabby.">Install Rabby ↗</a>
            ) : (
              <button className="btn-wallet" onClick={wallet.connect} disabled={wallet.status === "connecting"}>
                {wallet.status === "connecting" ? "Connecting…" : "Connect Wallet"}
              </button>
            )}
            {walletOpen && wallet.address && (
              <div className="wallet-pop" role="dialog" aria-label="Wallet">
                <div className="row2"><span>{wallet.walletName}</span><b>{shortAddr(wallet.address)}</b></div>
                <div className="row2"><span>Network</span><b style={{ color: wrongChain ? "var(--warn)" : undefined }}>{wrongChain ? `Chain ${wallet.chainId}` : "BNB Smart Chain"}</b></div>
                <div className="row2"><span>USDT (BSC)</span><b>{wallet.usdt == null ? "…" : fmtNum(wallet.usdt)}</b></div>
                <div className="row2"><span>BNB</span><b>{wallet.bnb == null ? "…" : fmtNum(wallet.bnb, 4)}</b></div>
                <p className="note" style={{ margin: "6px 0 10px" }}>Read-only. FlowPlan never asks you to sign or send anything.</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {wrongChain && <button className="small-btn" onClick={wallet.switchChain}>Switch to BNB Chain</button>}
                  <button className="small-btn" onClick={wallet.refreshBalances}>Refresh</button>
                  <button className="small-btn danger" onClick={() => { wallet.disconnect(); setWalletOpen(false); }}>Disconnect</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <MarketTicker quotes={prices} selected={symbol} onSelect={setSymbol} stale={stale} error={priceErr} />

      <MarketHeader
        symbol={symbol}
        row={row}
        prices={prices}
        query={query}
        setQuery={setQuery}
        pickerOpen={pickerOpen}
        setPickerOpen={setPickerOpen}
        onSelect={setSymbol}
        fundingLabel={fundingLabel}
      />

      <div className="pro-workspace">
      <div className="pro-main">
        <div className="pro-chart">
          <ChartSection
            symbol={symbol}
            interval={tf}
            onInterval={setTf}
            candles={candles}
            source={candleSrc}
            change24hPct={change24}
            loading={candleLoading}
            error={candleErr}
            stale={candleStale}
            levels={{ entry, tp: tpPx, sl: slPx, liq: liqPx, target: targetPx }}
          />
        </div>
        <OrderTicket
          symbol={symbol}
          inp={inp}
          set={set}
          moveMode={moveMode}
          setMoveMode={setMoveMode}
          target={target}
          setTarget={setTarget}
          entry={entry}
          targetPx={targetPx}
          slPx={slPx}
          slMove={slMove}
          tpPx={tpPx}
          tpMove={tpMove}
          moveSigned={moveSigned}
          liqPx={liqPx}
          planMode={planMode}
          setPlanMode={setPlanMode}
          active={active}
          overBalance={overBalance}
          suggestedCol={suggestedCol}
          riskUsdt={riskUsdt}
          setRiskUsdt={setRiskUsdt}
          rr={rr}
          saveMsg={saveMsg}
          onSave={savePlan}
        />
        <aside className="pro-rail" aria-label="Plan snapshot">
          <ResultsStrip {...stripProps} />
          <button type="button" className="rail-more" onClick={() => setDock("results")}>Full comparison</button>
        </aside>
      </div>

      <section className="pro-dock" ref={dockRef} aria-label="Plan workspace">
        <div className="dock-tabs">
          <div className="dock-tablist" role="tablist" aria-label="Workspace tabs">
            <button type="button" role="tab" aria-selected={dock === "results"} className={dock === "results" ? "on" : ""} onClick={() => setDock("results")}>Plan results</button>
            <button type="button" role="tab" aria-selected={dock === "plans"} className={dock === "plans" ? "on" : ""} onClick={() => setDock("plans")}>Saved plans</button>
            <button type="button" role="tab" aria-selected={dock === "analyses"} className={dock === "analyses" ? "on" : ""} onClick={() => setDock("analyses")}>Saved analyses</button>
            <button type="button" role="tab" aria-selected={dock === "alerts"} className={dock === "alerts" ? "on" : ""} onClick={() => setDock("alerts")}>Alerts / history</button>
            <button type="button" role="tab" aria-selected={dock === "howto"} className={dock === "howto" ? "on" : ""} onClick={() => setDock("howto")}>How it works</button>
          </div>
        </div>
        <div className="dock-body">
          {dock === "results" && (
            <PlanResults
              symbol={symbol}
              inp={inp}
              size={size}
              normal={normal}
              hyper={hyper}
              v={v}
              exitNote={exitNote}
              curTier={curTier}
              payoff={payoff}
              entry={entry}
              slPx={slPx}
              tpPx={tpPx}
              liqPx={liqPx}
              targetPx={targetPx}
              slMove={slMove}
              slNormal={slNormal ?? null}
              slHyper={slHyper ?? null}
              liqDist={liqDist}
              tpNormal={tpNormal}
              tpHyper={tpHyper}
              rr={rr}
              tpIsMove={tpIsMove}
            />
          )}
          {dock === "plans" && <PlanJournal current={shareable} onLoad={loadPlan} reloadToken={journalRev} />}
          {dock === "analyses" && (
            <SavedAnalyses
              symbol={symbol}
              interval={tf}
              plan={shareable}
              levels={{ entry, tp: tpPx, sl: slPx, liq: liqPx }}
              onOpen={(a) => {
                setSymbol(a.symbol);
                setTf(a.interval);
                setInp({ ...DEFAULT_INPUTS, ...a.plan.inputs });
                setMoveMode(a.plan.moveMode);
                setTarget(a.plan.target);
                document.querySelector(".chart-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            />
          )}
          {dock === "alerts" && <AlertsPanel api={alerts} symbol={symbol} embedded />}
          {dock === "howto" && (
            <HowItWorks
              inp={inp}
              set={set}
              setInp={setInp}
              setMoveMode={setMoveMode}
              setTarget={setTarget}
              size={size}
              normal={normal}
              hyper={hyper}
              curTier={curTier}
            />
          )}
        </div>
      </section>
      </div>

      <footer className="ftr pro-ftr">
        <div className="ftr-top">
          <div className={`online-pill ${liveState}`}>
            <span className="dot" />
            {liveText}
            {row && <small>Oracle {fmtLagos(row.timestamp)}</small>}
          </div>
          <div className="links">
            <a className="doclink" href="https://x.com/emnirex" {...ext}>X @emnirex ↗</a>
            <a className="doclink" href={DOCS_HOME} {...ext}>Docs ↗</a>
            <a className="doclink" href={HERTZFLOW} {...ext}>HertzFlow app ↗</a>
          </div>
        </div>
        <div>
          <div><strong>Estimates only, not financial advice, check the official app.</strong></div>
          <div style={{ marginTop: 4 }}>FlowPlan is an unofficial community tool. Not affiliated with or endorsed by HertzFlow.</div>
        </div>
        <div className="assumptions">
          Assumptions: {inp.normalFeeBps} bps fees each way (docs 4–6) · {fmtSigned(inp.fundingRatePctPerHour, 4)}%/h funding ({inp.fundingRatePctPerHour === DEFAULT_INPUTS.fundingRatePctPerHour ? "illustrative; use the live 1h net rate" : "your input"}) · profit share on gross directional PnL · price impact{inp.rebateEnabled ? "" : " and loss rebate"} omitted · Normal cap and Hyper min size are docs examples; Hyper max and the slider follow the live 95x badge (market-specific). 24h high / low / volume and price charts are reference data (Binance or COMEX gold), not the HertzFlow oracle. Liquidity and open interest are not shown here — check the official app.
        </div>
      </footer>
      {alerts.open && <AlertsPanel api={alerts} symbol={symbol} />}
      <AlertToasts toasts={alerts.toasts} onDismiss={alerts.dismissToast} panelOpen={alerts.open} />
      <HertzAI plan={aiPlan} openSignal={aiSignal} />
    </div>
  );
}
