"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_INPUTS, DOCS, PROFIT_TIERS, RULES, approxLiqDistancePct, approxLiqPrice, collateralFromRisk, compare,
  fmtLev, fmtNum, fmtPct, fmtPrice, fmtSigned, movePctToPrice, payoffSeries, pnlPctToMovePct, riskReward,
  targetToMovePct, tierIndexForRoi, type Check, type Inputs, type ModeResult, type Side,
} from "@/lib/calc";
import { DEFAULT_MARKET, TRADED_MARKETS, filterTradedPrices, type CandleInterval, type MarketQuote } from "@/lib/markets";
import { BSC_CHAIN_ID, shortAddr } from "@/lib/wallet";
import type { ShareablePlan } from "@/lib/plan";
import NumInput from "./NumInput";
import Tip from "./Tip";
import { useWallet } from "./useWallet";
import ChartSection from "./ChartSection";
import SavedAnalyses from "./SavedAnalyses";
import type { Candle } from "./PriceChart";
import PayoffChart from "./PayoffChart";
import PlanJournal, { planFromSearch } from "./PlanJournal";
import HertzAI from "./HertzAI";
import MarketTicker from "./MarketTicker";
import AlertsPanel, { AlertsButton, AlertToasts } from "./AlertsPanel";
import { useMarketAlerts } from "./useMarketAlerts";
import type { AiPlanContext } from "@/lib/ai";
import type { PlanSnapshot } from "@/lib/alerts";

const HERTZFLOW = DOCS.app;
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

function fmtLagos(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);
  return `${date}, ${time} Africa/Lagos`;
}

/* ---- leverage slider: log scale 1.1x → 95x (live market max) ---- */
const LMIN = RULES.minLeverage;
const LMAX = RULES.sliderMaxLeverage;
const levToPos = (l: number) => (Math.log(l / LMIN) / Math.log(LMAX / LMIN)) * 1000;
const posToLev = (p: number) => {
  const l = LMIN * Math.pow(LMAX / LMIN, p / 1000);
  return l < 10 ? Math.round(l * 10) / 10 : Math.round(l);
};

function Logo({ size = 40 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="logo" src="/flowplan-logo.png" alt="FlowPlan logo" width={size} height={size} />;
}

function Tick({ level }: { level: Check["level"] }) {
  const sym = level === "ok" ? "✓" : level === "fail" ? "✕" : level === "warn" ? "!" : "i";
  return <div className={`tick ${level}`} aria-hidden="true">{sym}</div>;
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
  const hydrated = useRef(false);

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
  const winner = v.winner;
  const size = normal.size;

  const moveSigned = effInputs.movePct;
  const targetPx = entry ? movePctToPrice(entry, moveSigned, inp.side) : null;
  const slMove = inp.slPnlPct != null ? pnlPctToMovePct(inp.slPnlPct, inp.leverage) : null;
  const slPx = entry && slMove != null ? movePctToPrice(entry, slMove, inp.side) : null;
  const tpMove = inp.tpPnlPct != null ? pnlPctToMovePct(inp.tpPnlPct, inp.leverage) : null;
  const tpPx = entry && tpMove != null ? movePctToPrice(entry, tpMove, inp.side) : null;
  const liqDist = approxLiqDistancePct(inp.leverage);
  const liqPx = entry ? approxLiqPrice(entry, inp.leverage, inp.side) : null;
  const overBalance = wallet.usdt != null && inp.collateral > wallet.usdt;
  const filtered = prices.filter((p) => p.symbol.toLowerCase().includes(query.trim().toLowerCase()));
  const curTier = tierIndexForRoi(hyper.roiGrossPct);
  const resultsRef = useRef<HTMLElement>(null);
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

  const loadPlan = (plan: ShareablePlan) => {
    setSymbol(plan.symbol);
    setInp({ ...DEFAULT_INPUTS, ...plan.inputs });
    setMoveMode(plan.moveMode);
    setTarget(plan.target);
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const card = (r: ModeResult) => {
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
              <div className="k">Open + close fees <Tip text={`Normal mode charges an open fee and a close fee of 4–6 bps of position size each (varies by market). You set ${inp.normalFeeBps} bps in Settings.`} href={DOCS.hyperLev + "#key-differences-vs.-normal-mode"} />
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
          {r.checks.map((c) => (
            <div className="check" key={c.id}>
              <Tick level={c.level} />
              <span><b>{c.title}</b> — {c.detail}</span>
            </div>
          ))}
        </div>
      </article>
    );
  };

  return (
    <div className="shell">
      <header className="hdr">
        <div className="brand">
          <Logo />
          <div>
            <div className="wordmark">FlowPlan</div>
            <div className="tag">a community tool for <em>HertzFlow</em></div>
          </div>
        </div>
        <div className="head-right">
          <div className="byline">by <strong>@emnirex</strong> · Hertzflow Africa</div>
          {priceErr && !prices.length ? (
            <div className="pill err"><span className="dot" /> Oracle offline</div>
          ) : !prices.length ? (
            <div className="pill load"><span className="dot" /> Loading oracle…</div>
          ) : (
            <div className={`pill ${stale || priceErr ? "err" : "live"}`}><span className="dot" /> {stale || priceErr ? "Oracle stale" : "Oracle live"} · {symbol}</div>
          )}
          <div className="head-tools">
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
          <a className="btn-trade" href={HERTZFLOW} {...ext}>Trade on HertzFlow →</a>
        </div>
        <div className="mobile-status">
          <span>by <b>@emnirex</b> ·</span>
          <span>Hertzflow Africa · <span style={{ fontFamily: "var(--mono)", color: priceErr || stale ? "var(--loss)" : "var(--long)" }}>{priceErr && !prices.length ? "oracle offline" : prices.length ? (stale || priceErr ? "● stale" : "● live") : "loading…"}</span></span>
        </div>
      </header>

      <MarketTicker quotes={prices} selected={symbol} onSelect={setSymbol} stale={stale} error={priceErr} />

      <div className="metrics" aria-label="Plan snapshot">
        <div><span>Position</span><b>{fmtNum(size, 0)} USDT</b><small>{fmtNum(inp.collateral, 0)} × {fmtLev(inp.leverage)}</small></div>
        <div>
          <span>Risk / reward</span>
          <b>{rr.ratio != null ? `${fmtNum(rr.ratio, 2)} R` : "—"}</b>
          <small>{rr.ratio == null ? "Add a stop loss" : rr.rewardSource === "tp" ? "Reward uses take profit" : "Reward uses expected move"}</small>
        </div>
        <div><span>Liq. distance</span><b>~{fmtNum(liqDist, 1)}%</b><small>{liqPx ? `liq ${fmtPrice(liqPx)}` : "approx. 1 / leverage"}</small></div>
        <div><span>Funding</span><b>{fmtSigned(inp.fundingRatePctPerHour, 4)}%/h</b><small>{fmtNum(inp.holdHours, inp.holdHours % 1 ? 1 : 0)}h hold</small></div>
        <div>
          <span>Better mode</span>
          <b className={winner === "tie" ? "" : (winner === "hyper" ? (v.hyperBlocked ? "" : "pos-t") : "pos-t")}>
            {winner === "tie" ? "Tie" : winner === "hyper" ? "Hyper Lev" : "Normal"}
          </b>
          <small>{winner === "tie" ? "Same net" : `${fmtSigned(winner === "hyper" ? hyper.netPnl : normal.netPnl)} USDT net`}</small>
        </div>
      </div>

      <main className="main">
        <ChartSection
          symbol={symbol}
          interval={tf}
          onInterval={setTf}
          candles={candles}
          source={candleSrc}
          change24hPct={chg}
          loading={candleLoading}
          error={candleErr}
          stale={candleStale}
          levels={{ entry, tp: tpPx, sl: slPx, liq: liqPx, target: targetPx }}
        />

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

        <section className="panel inputs" aria-label="Trade setup">
          <div className="kicker">Trade setup <span>USDT collateral · BNB Chain</span></div>

          <div className="market-row">
            <div>
              <div className="m-label">Market</div>
              <button className="m-name" onClick={() => { setPickerOpen((o) => !o); setQuery(""); }} aria-haspopup="listbox" aria-expanded={pickerOpen}>
                {symbol} <span className="chev">▾</span>
              </button>
            </div>
            <div className="m-price">
              <div className="px">{entry ? fmtPrice(entry) : priceErr ? "—" : "…"}{chg != null && entry ? <span className={chg >= 0 ? "pos-t" : "neg-t"} style={{ fontSize: 12, marginLeft: 8 }}>{fmtPct(chg, 2)}</span> : null}</div>
              <div className="when">HertzFlow Oracle<br />{row ? fmtLagos(row.timestamp) : priceErr ? "price unavailable" : "loading…"}</div>
            </div>
            {pickerOpen && (
              <div className="dropdown">
                <input autoFocus placeholder={`Search ${TRADED_MARKETS.length} markets (BTC, ETH, BNB, XAU)`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search markets" />
                <ul role="listbox">
                  {TRADED_MARKETS.flatMap((m, i) => {
                    const p = filtered.find((r) => r.symbol === m.symbol);
                    if (!p) return [];
                    const prevVisible = TRADED_MARKETS.slice(0, i).some((x) => filtered.some((r) => r.symbol === x.symbol) && x.category === m.category);
                    return [(
                      <li key={p.symbol}>
                        {!prevVisible && <div className="cat">{m.category}</div>}
                        <button className={p.symbol === symbol ? "sel" : ""} role="option" aria-selected={p.symbol === symbol}
                          onClick={() => { setSymbol(p.symbol); setPickerOpen(false); }}>
                          <span>{p.symbol}</span><span className="p">{fmtPrice(p.price)}</span>
                        </button>
                      </li>
                    )];
                  })}
                  {!filtered.length && <li className="note" style={{ padding: 8 }}>{prices.length ? "No market matches." : "Prices not loaded yet."}</li>}
                </ul>
              </div>
            )}
          </div>
          {priceErr && (
            <div className="banner-err">
              Couldn’t reach the HertzFlow Oracle ({priceErr}). {prices.length ? "Showing the last prices; retrying every 15s." : "Retrying every 15s — the planner math still works with % moves."}
              {" "}<button className="small-btn" onClick={loadPrices}>Retry now</button>
            </div>
          )}

          <div className="toggle" role="group" aria-label="Side">
            {(["long", "short"] as Side[]).map((sd) => (
              <button key={sd} className={`tog ${inp.side === sd ? (sd === "long" ? "on-long" : "on-short") : ""}`} aria-pressed={inp.side === sd} onClick={() => set("side", sd)}>
                {sd === "long" ? "Long" : "Short"}
              </button>
            ))}
          </div>

          <div className="field">
            <div className="field-label">
              <span>Collateral <Tip text="USDT you put up. Minimum 10 USDT. Position size = collateral × leverage." href={DOCS.positionMgmt + "#order-parameters"} /></span>
              <span className="hint">min 10 USDT{wallet.usdt != null ? ` · wallet ${fmtNum(wallet.usdt)}` : ""}</span>
            </div>
            <div className={`box ${inp.collateral < RULES.minCollateral || overBalance ? "bad" : ""}`}>
              <NumInput ariaLabel="Collateral in USDT" value={inp.collateral} onChange={(x) => set("collateral", Math.max(0, x ?? 0))} />
              <span className="unit">USDT</span>
            </div>
            {wallet.status === "connected" && wallet.usdt != null && (
              <button className="small-btn" style={{ alignSelf: "flex-start" }} onClick={() => set("collateral", Math.max(RULES.minCollateral, Math.floor(wallet.usdt! * 100) / 100))}>Use balance</button>
            )}
            {wallet.message && <div className="banner-warn">{wallet.message}</div>}
            {wallet.balanceError && <div className="banner-warn">{wallet.balanceError}</div>}
            {overBalance && <div className="pxs bad">Collateral is more than your {fmtNum(wallet.usdt!)} USDT wallet balance.</div>}
            {wallet.status === "no-wallet" && <div className="pxs">No browser wallet found. <a className="doclink" href="https://rabby.io/" {...ext}>Get Rabby ↗</a> to see your USDT balance (optional).</div>}
          </div>

          <div className="field">
            <div className="field-label">
              <span>Leverage <Tip text="Live HertzFlow markets show a 95x max. Defaults: Normal 1.1x–50x (docs example for majors), Hyper Lev 85x–95x (docs high-min example, capped at the live 95x). Edit both in Settings to match the app." href={DOCS.leverage} /></span>
              <span className="hint" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input className="lev-num" aria-label="Leverage value" inputMode="decimal" value={inp.leverage}
                  onChange={(e) => { const n = Number(e.target.value); if (isFinite(n) && n > 0) set("leverage", Math.min(LMAX, n)); }}
                  onBlur={() => set("leverage", Math.min(LMAX, Math.max(LMIN, inp.leverage)))} />
                x · size {fmtNum(size, 0)} USDT
              </span>
            </div>
            <input type="range" className="lev" min={0} max={1000} step={1} aria-label="Leverage slider"
              value={levToPos(Math.min(LMAX, Math.max(LMIN, inp.leverage)))}
              style={{ ["--fill" as string]: `${levToPos(Math.min(LMAX, Math.max(LMIN, inp.leverage))) / 10}%` }}
              onChange={(e) => set("leverage", posToLev(Number(e.target.value)))} />
            <div className="lev-scale">
              {[1.1, 10, 50, 85, 95].map((l) => (
                <span key={l} style={{ left: `${Math.min(97, Math.max(3, levToPos(l) / 10))}%` }}>{l}x</span>
              ))}
            </div>
            <p className="note">Normal: 1.1x–{fmtLev(inp.normalMaxLeverage)} · Hyper Lev: {fmtLev(inp.hyperMinLeverage)}–{fmtLev(inp.hyperMaxLeverage)} (Normal cap from docs; Hyper max follows the live 95x badge)</p>
          </div>

          <div className="two">
            <div className="field">
              <div className="field-label">
                <span>Expected move</span>
                <span className="seg" role="group" aria-label="Move input type">
                  <button className={moveMode === "pct" ? "on" : ""} onClick={() => setMoveMode("pct")}>%</button>
                  <button className={moveMode === "price" ? "on" : ""} disabled={!entry} onClick={() => { setTarget(null); setMoveMode("price"); }}>px</button>
                </span>
              </div>
              {moveMode === "pct" || !entry ? (
                <div className="box">
                  <NumInput ariaLabel="Expected price move percent" value={inp.movePct} onChange={(x) => set("movePct", x ?? 0)} />
                  <span className="unit">%</span>
                </div>
              ) : (
                <div className="box">
                  <NumInput ariaLabel="Target price" value={target} onChange={(x) => setTarget(x)} />
                  <span className="unit">px</span>
                </div>
              )}
              <div className="pxs">{moveMode === "pct" ? (targetPx ? `target px ${fmtPrice(targetPx)}` : "+ = in your favour") : `${fmtPct(moveSigned, 3)} in your favour`}</div>
            </div>
            <div className="field">
              <div className="field-label"><span>Hold time</span></div>
              <div className="box">
                <NumInput ariaLabel="Hold time in hours" value={inp.holdHours} onChange={(x) => set("holdHours", Math.max(0, x ?? 0))} />
                <span className="unit">hours</span>
              </div>
              <div className="pxs">for funding estimate</div>
            </div>
          </div>

          <div className="two">
            <div className="field">
              <div className="field-label">
                <span>Stop loss <Tip text="As PnL % of collateral. Normal: optional, ≥ −80%. Hyper Lev: required, between −80% and −30%. Leave empty for no SL (Normal only)." href={DOCS.slRules} /></span>
              </div>
              <div className={`box ${hyper.checks.find((c) => c.id === "sl")?.level === "fail" ? "bad" : ""}`}>
                <NumInput ariaLabel="Stop loss PnL percent" value={inp.slPnlPct} allowEmpty placeholder="none"
                  onChange={(x) => set("slPnlPct", x == null ? null : -Math.abs(x))} />
                <span className="unit">% PnL</span>
              </div>
              <div className="pxs">{slPx ? `${fmtPrice(slPx)} · ${fmtPct(slMove!, 2)}` : slMove != null ? `${fmtPct(slMove, 2)} price` : "no SL (Hyper needs one)"}</div>
            </div>
            <div className="field">
              <div className="field-label"><span>Take profit <Tip text="Optional, as PnL % of collateral (max +2,500%). If your expected move goes past it, FlowPlan caps the exit at the TP." href={DOCS.positionMgmt + "#order-parameters"} /></span></div>
              <div className="box">
                <NumInput ariaLabel="Take profit PnL percent" value={inp.tpPnlPct} allowEmpty placeholder="none"
                  onChange={(x) => set("tpPnlPct", x == null ? null : Math.min(RULES.tpMax, Math.abs(x)))} />
                <span className="unit">% PnL</span>
              </div>
              <div className="pxs">{tpPx ? `${fmtPrice(tpPx)} · ${fmtPct(tpMove!, 2)}` : `at expected move ${fmtPct(moveSigned * inp.leverage, 2)}`}</div>
            </div>
          </div>

          <div className="risk-box">
            <div className="field-label">
              <span>Size from risk <Tip text="Sets your collateral so that if the stop loss is hit you lose about this much USDT (before fees). Formula: collateral = risk ÷ |SL %|." /></span>
              {rr.ratio != null ? <span className="rr-pill">{fmtNum(rr.ratio, 2)}R {rr.rewardSource === "tp" ? "to TP" : "to expected move"}</span> : <span className="rr-pill warn">R:R needs a stop loss</span>}
            </div>
            <div className="row-apply">
              <div className="box" style={{ flex: 1, minWidth: 140 }}>
                <NumInput ariaLabel="USDT to risk if stop loss hits" value={riskUsdt} allowEmpty placeholder="risk"
                  onChange={(x) => setRiskUsdt(x == null ? null : Math.max(0, x))} />
                <span className="unit">USDT risk</span>
              </div>
              <button className="small-btn accent" disabled={suggestedCol == null} onClick={() => suggestedCol != null && set("collateral", Math.round(suggestedCol * 100) / 100)}>
                Apply {suggestedCol != null ? fmtNum(suggestedCol, 2) : "—"} USDT
              </button>
            </div>
            <p className="note">
              {inp.slPnlPct == null
                ? "Add a stop loss first, then type how much USDT you can afford to lose."
                : suggestedCol == null
                  ? "Enter a risk amount."
                  : `A ${fmtPct(inp.slPnlPct, 0)} SL on ${fmtNum(suggestedCol, 2)} USDT collateral risks about ${fmtNum(riskUsdt ?? 0)} USDT (fees extra on Normal). Size would be ${fmtNum(suggestedCol * inp.leverage, 0)} USDT.`}
            </p>
          </div>

          <div className="field">
            <div className="field-label">
              <span>Funding / borrow <Tip text="Net hourly holding rate (funding + borrow), signed for you: negative = you pay. The default −0.004%/h is illustrative only. Copy the live 1h net rate from the HertzFlow trade panel." href={DOCS.fees} /></span>
              <span className="hint">illustrative default</span>
            </div>
            <div className="box">
              <NumInput ariaLabel="Funding and borrow rate percent per hour" value={inp.fundingRatePctPerHour} onChange={(x) => set("fundingRatePctPerHour", x ?? 0)} />
              <span className="unit">% / hour</span>
            </div>
          </div>

          <details className="settings">
            <summary>Settings (market-specific)</summary>
            <div className="grid">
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
            <button className="small-btn" style={{ marginTop: 10 }} onClick={() => { setInp(DEFAULT_INPUTS); setMoveMode("pct"); setTarget(null); }}>Reset to example</button>
          </details>

          <p className="note">Same market-order inputs in both modes. Hyper Lev is market-only; Normal also allows limits.</p>
          <div className="math">
            <div className="math-kicker">How the numbers work</div>
            <div className="math-row"><span>Position</span><b>{fmtNum(inp.collateral, inp.collateral % 1 ? 2 : 0)} × {fmtLev(inp.leverage)} = {fmtNum(size, 0)} USDT</b></div>
            <div className="math-row"><span>Gross PnL</span><b>{fmtNum(size, 0)} × {fmtPct(hyper.effectiveMovePct, 3)} = {fmtSigned(hyper.grossPnl)}</b></div>
            <div className="math-row"><span>ROI</span><b>{fmtSigned(hyper.grossPnl)} / {fmtNum(inp.collateral, 0)} = {fmtPct(hyper.roiGrossPct)} → keep {fmtNum(hyper.keepPct ?? 0, 1)}%</b></div>
          </div>
          <button className="cta" onClick={() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Compare modes</button>
        </section>

        <div className="results-col" ref={resultsRef as React.RefObject<HTMLDivElement>}>
          <section className={`panel verdict ${v.hyperBlocked && winner === "hyper" ? "blocked" : ""}`} aria-label="Verdict">
            <div className="badge">{v.hyperBlocked && winner === "hyper" ? "Check rules" : winner === "tie" ? "Tie" : "Better choice"}</div>
            <div>
              <h2>{v.headline}</h2>
              <p>{v.reason}{v.hyperBlocked && winner === "hyper" ? " Fix the failed Hyper Lev rule below before you can use it." : ""}</p>
              {exitNote && <p>{exitNote}</p>}
            </div>
            <a className="open-cta" href={HERTZFLOW} {...ext}>Open this trade on HertzFlow →</a>
          </section>
          <div className="cards">
            {card(normal)}
            {card(hyper)}
          </div>
        </div>

        <PayoffChart points={payoff} entry={entry} sl={slPx} tp={tpPx} liq={liqPx} target={targetPx} side={inp.side} />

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

        <PlanJournal current={shareable} onLoad={loadPlan} />

        <details className="panel explain span-2">
          <summary className="explain-sum">How the numbers work, step by step</summary>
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
        </details>
      </main>

      <footer className="ftr">
        <div>
          <div><strong>Estimates only, not financial advice, check the official app.</strong></div>
          <div className="links">
            <a className="doclink" href={HERTZFLOW} {...ext}>HertzFlow app ↗</a>
            <a className="doclink" href={DOCS.home} {...ext}>Official docs ↗</a>
            <a className="doclink" href="https://x.com/emnirex" {...ext}>@emnirex ↗</a>
          </div>
          <div style={{ marginTop: 4 }}>FlowPlan is an unofficial community tool. Not affiliated with or endorsed by HertzFlow.</div>
        </div>
        <div className="assumptions">
          Assumptions: {inp.normalFeeBps} bps fees each way (docs 4–6) · {fmtSigned(inp.fundingRatePctPerHour, 4)}%/h funding ({inp.fundingRatePctPerHour === DEFAULT_INPUTS.fundingRatePctPerHour ? "illustrative; use the live 1h net rate" : "your input"}) · profit share on gross directional PnL · price impact{inp.rebateEnabled ? "" : " and loss rebate"} omitted · Normal cap and Hyper min size are docs examples; Hyper max and the slider follow the live 95x badge (market-specific). Price charts are reference candles (Binance or COMEX gold), not the HertzFlow oracle.
        </div>
      </footer>
      {alerts.open && <AlertsPanel api={alerts} symbol={symbol} />}
      <AlertToasts toasts={alerts.toasts} onDismiss={alerts.dismissToast} panelOpen={alerts.open} />
      <HertzAI plan={aiPlan} />
    </div>
  );
}
