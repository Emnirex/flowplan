"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_INPUTS, DOCS, PROFIT_TIERS, RULES, approxLiqDistancePct, approxLiqPrice, compare, fmtLev, fmtNum,
  fmtPct, fmtPrice, fmtSigned, movePctToPrice, pnlPctToMovePct, targetToMovePct, tierIndexForRoi,
  type Check, type Inputs, type ModeResult, type Side,
} from "@/lib/calc";
import { DEFAULT_MARKET, TRADED_MARKETS, filterTradedPrices } from "@/lib/markets";
import { BSC_CHAIN_ID, shortAddr } from "@/lib/wallet";
import NumInput from "./NumInput";
import Tip from "./Tip";
import { useWallet } from "./useWallet";

interface PriceRow { symbol: string; price: number; timestamp: number }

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

function Logo({ size = 52 }: { size?: number }) {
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
  const [prices, setPrices] = useState<PriceRow[]>([]);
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

  // keep target price in sync when switching to price mode / market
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

  /* ---------- derived display ---------- */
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

  const exitNote =
    normal.exitReason === "tp" ? `Your expected move reaches your TP, so the exit is capped at +${fmtNum(inp.tpPnlPct ?? 0, 2)}% PnL.`
    : normal.exitReason === "sl" ? `Your expected move hits your SL first, so the exit is capped at ${fmtNum(inp.slPnlPct ?? 0, 0)}% PnL.`
    : normal.exitReason === "liquidation" ? "This move would liquidate the position (loss ≥ collateral) before you exit. A 20 bps liquidation fee applies."
    : null;

  /* ---------- render helpers ---------- */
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
      {/* ================= HEADER ================= */}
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
          <a className="btn-trade" href={HERTZFLOW} {...ext}>Trade on HertzFlow →</a>
        </div>
        <div className="mobile-status">
          <span>by <b>@emnirex</b> ·</span>
          <span>Hertzflow Africa · <span style={{ fontFamily: "var(--mono)", color: priceErr || stale ? "var(--loss)" : "var(--long)" }}>{priceErr && !prices.length ? "oracle offline" : prices.length ? (stale || priceErr ? "● stale" : "● live") : "loading…"}</span></span>
        </div>
      </header>

      {/* ================= MAIN ================= */}
      <main className="main">
        {/* -------- inputs -------- */}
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
              <div className="px">{entry ? fmtPrice(entry) : priceErr ? "—" : "…"}</div>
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
              <span className="hint">min 10 USDT</span>
            </div>
            <div className={`box ${inp.collateral < RULES.minCollateral || overBalance ? "bad" : ""}`}>
              <NumInput ariaLabel="Collateral in USDT" value={inp.collateral} onChange={(x) => set("collateral", Math.max(0, x ?? 0))} />
              <span className="unit">USDT</span>
            </div>
            {wallet.status === "connected" && (
              <div className="bal">
                <span>Wallet: <b>{wallet.usdt == null ? (wallet.loadingBalances ? "…" : "—") : fmtNum(wallet.usdt)}</b> USDT · <b>{wallet.bnb == null ? "…" : fmtNum(wallet.bnb, 4)}</b> BNB</span>
                <button className="small-btn" disabled={!wallet.usdt} onClick={() => wallet.usdt && set("collateral", Math.floor(wallet.usdt * 100) / 100)}>Use balance</button>
              </div>
            )}
            {wrongChain && <div className="banner-warn">Your wallet is on chain {wallet.chainId}. HertzFlow runs on BNB Smart Chain. <button className="small-btn" onClick={wallet.switchChain}>Switch</button> (balances above are read from BSC either way)</div>}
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
            <button className="small-btn" style={{ marginTop: 10 }} onClick={() => { setInp(DEFAULT_INPUTS); setMoveMode("pct"); }}>Reset to example</button>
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

        {/* -------- results -------- */}
        <section className="results" ref={resultsRef} aria-label="Comparison" style={{ scrollMarginTop: 90 }}>
          <div className={`verdict ${v.hyperBlocked && v.winner === "hyper" ? "blocked" : ""}`}>
            <div className="badge">{winner === "tie" ? "Tie" : v.hyperBlocked && winner === "hyper" ? "Check rules" : "Better choice"}</div>
            <div>
              <h2>{v.headline}</h2>
              <p>{v.reason}{v.hyperBlocked && winner === "hyper" ? " Fix the failed Hyper Lev rule below before you can use it." : ""}</p>
            </div>
            <a className="open-cta" href={HERTZFLOW} {...ext}>Open this trade on HertzFlow →</a>
          </div>
          {exitNote && <div className="banner-warn">{exitNote}</div>}

          <div className="cards">
            {card(normal)}
            {card(hyper)}
          </div>

          {slNormal && slHyper && (
            <div className="panel strip" aria-label="If your stop loss is hit">
              <div className="kicker">If your stop loss is hit <span>{fmtNum(inp.slPnlPct ?? 0, 0)}% PnL · price {fmtPct(res.slMovePct ?? 0, 2)}{slPx ? ` · ${fmtPrice(slPx)}` : ""}</span></div>
              <div className="sl-grid">
                <div className="sl-cell">
                  <div className="t">Normal</div>
                  <div className={`a ${slNormal.netPnl >= 0 ? "pos-t" : "neg-t"}`}>{fmtSigned(slNormal.netPnl)} USDT</div>
                  <div className="s">{fmtSigned(slNormal.grossPnl)} loss − {fmtNum(slNormal.fees)} fees {fmtSigned(slNormal.funding)} funding{slNormal.rebate > 0 ? ` + ${fmtNum(slNormal.rebate)} rebate` : ""} · {fmtPct(slNormal.roiNetPct, 1)}</div>
                </div>
                <div className="sl-cell">
                  <div className="t">Hyper Lev</div>
                  <div className={`a ${slHyper.netPnl >= 0 ? "pos-t" : "neg-t"}`}>{fmtSigned(slHyper.netPnl)} USDT</div>
                  <div className="s">{fmtSigned(slHyper.grossPnl)} loss, no profit share, 0 fees {fmtSigned(slHyper.funding)} funding · {fmtPct(slHyper.roiNetPct, 1)}</div>
                </div>
              </div>
              <p>Hyper Lev charges nothing extra on a losing close (docs: “no profit-share fee applies on losing trades”). SL closes as a market order, so real fills can differ.</p>
            </div>
          )}

          <div className="panel strip liq">
            <div>
              <div className="kicker">Rough liquidation distance <Tip text="Approximate only: ~1 / leverage. The real liquidation price also depends on maintenance margin and accrued fees. A 20 bps liquidation fee is charged on position size." href={DOCS.liquidation} /></div>
              <div className="big">~<b>{fmtNum(liqDist, 1)}%</b> {inp.side === "long" ? "below" : "above"} entry{liqPx ? ` · ${fmtPrice(liqPx)} USDT` : ""}</div>
              <p>Approx. 1 / leverage for a {inp.side}. Excludes maintenance margin, fees and the 20 bps liquidation fee ({fmtNum((size * RULES.liquidationFeeBps) / 10000)} USDT on this size).</p>
            </div>
            <div>
              <div className="gauge" aria-hidden="true"><div className="gtrack" /><div className="gmark" style={{ left: `${Math.min(100, (liqDist / 20) * 100)}%` }} /></div>
              <div className="gauge-scale"><span>liq 0%</span><span>10%</span><span>20%+ room</span></div>
            </div>
          </div>

          <div className="panel strip explain" aria-label="How the numbers work">
            <div className="kicker">How the numbers work <span>step by step</span></div>
            <div className="formula">
              Size = {fmtNum(inp.collateral)} × {fmtLev(inp.leverage)} = <b>{fmtNum(size)}</b> USDT<br />
              Gross PnL = size × move = {fmtNum(size)} × {fmtPct(normal.effectiveMovePct, 4)} = <b>{fmtSigned(normal.grossPnl)}</b>{normal.exitReason !== "expected" ? ` (capped by ${normal.exitReason.toUpperCase()})` : ""}<br />
              Funding = size × rate × hours = {fmtNum(size)} × {fmtSigned(inp.fundingRatePctPerHour, 4)}% × {inp.holdHours} = <b>{fmtSigned(normal.funding)}</b><br />
              <b>Normal</b> net = gross − open fee − close fee + funding{inp.rebateEnabled ? " + rebate" : ""} = {fmtSigned(normal.grossPnl)} − {fmtNum(normal.openFee)} − {fmtNum(normal.closeFee)} {fmtSigned(normal.funding)}{inp.rebateEnabled ? ` + ${fmtNum(normal.rebate)}` : ""} = <b>{fmtSigned(normal.netPnl)}</b><br />
              <b>Hyper Lev</b> ROI = gross / collateral = {fmtPct(hyper.roiGrossPct)} → keep {fmtNum(hyper.keepPct ?? 0, 2)}%; share = {hyper.grossPnl > 0 ? `${fmtNum(hyper.grossPnl)} × ${fmtNum(100 - (hyper.keepPct ?? 0), 2)}%` : "0 (loss)"} = <b>{fmtNum(hyper.profitShare)}</b><br />
              <b>Hyper Lev</b> net = gross − share + funding = {fmtSigned(hyper.grossPnl)} − {fmtNum(hyper.profitShare)} {fmtSigned(hyper.funding)} = <b>{fmtSigned(hyper.netPnl)}</b>
            </div>
            <h4>Hyper Lev profit-sharing tiers <a className="doclink" href={DOCS.profitTiers} {...ext} style={{ fontSize: 11 }}>docs ↗</a></h4>
            <table>
              <thead><tr><th>ROI % at close</th><th>You keep</th></tr></thead>
              <tbody>
                {PROFIT_TIERS.map((t, i) => (
                  <tr key={t.label} className={hyper.grossPnl > 0 && i === curTier ? "cur" : ""}>
                    <td className="m">{isFinite(t.to) ? `${fmtNum(t.from, 0)}% – ${fmtNum(t.to, 0)}%` : `> ${fmtNum(t.from, 0)}%`}</td>
                    <td className="m">{t.keepFrom === t.keepTo ? `${t.keepFrom * 100}% of profits` : `${t.keepFrom * 100}% → ${t.keepTo * 100}% (linear)`}{hyper.grossPnl > 0 && i === curTier ? ` ← you: ${fmtNum(hyper.keepPct ?? 0, 1)}%` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>Profit share is on gross directional PnL before fees; funding, borrow and price impact settle separately. Price impact (settled at close) and slippage are not modelled.</p>
            <h4>Glossary</h4>
            <div className="glossary">
              <div><b>Normal mode</b> — pays 4–6 bps open + close fees; market & limit orders; optional SL. <a className="doclink" href={DOCS.hyperLev + "#key-differences-vs.-normal-mode"} {...ext}>↗</a></div>
              <div><b>Hyper Lev</b> — 0% open/close fees, tiered profit share on wins, nothing extra on losses. <a className="doclink" href={DOCS.hyperLev} {...ext}>↗</a></div>
              <div><b>ROI</b> — PnL as % of your collateral (not of position size). <a className="doclink" href={DOCS.profitTiers} {...ext}>↗</a></div>
              <div><b>Funding / borrow</b> — hourly holding fees, charged in both modes. <a className="doclink" href={DOCS.fees} {...ext}>↗</a></div>
              <div><b>Loss rebate</b> — Normal only, weaker OI side, collateral × factor (≤ 20%) on a losing close. <a className="doclink" href={DOCS.lossRebate} {...ext}>↗</a></div>
              <div><b>Liquidation</b> — auto-close near ~1/leverage against you; 20 bps fee. <a className="doclink" href={DOCS.liquidation} {...ext}>↗</a></div>
              <div><b>Oracle price</b> — HertzFlow’s mark price feed used for entry and exit. <a className="doclink" href={DOCS.oracleApi} {...ext}>↗</a></div>
              <div><b>RFQ perps</b> — HertzFlow perpetuals on BNB Chain with USDT collateral. <a className="doclink" href={DOCS.home} {...ext}>↗</a></div>
            </div>
          </div>
        </section>
      </main>

      {/* ================= FOOTER ================= */}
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
          Assumptions: {inp.normalFeeBps} bps fees each way (docs 4–6) · {fmtSigned(inp.fundingRatePctPerHour, 4)}%/h funding ({inp.fundingRatePctPerHour === DEFAULT_INPUTS.fundingRatePctPerHour ? "illustrative; use the live 1h net rate" : "your input"}) · profit share on gross directional PnL · price impact{inp.rebateEnabled ? "" : " and loss rebate"} omitted · Normal cap and Hyper min size are docs examples; Hyper max and the slider follow the live 95x badge (market-specific).
        </div>
      </footer>
    </div>
  );
}
