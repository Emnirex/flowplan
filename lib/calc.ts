/**
 * FlowPlan math. Pure functions only (no React, no fetch) so everything here is unit-tested.
 *
 * Sources (HertzFlow official docs):
 *  - Hyper Lev:        https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/hyper-lev
 *  - Position mgmt:    https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/position-management
 *
 * Conventions
 *  - All money is in USDT.
 *  - "ROI" / "PnL %" is measured on collateral (docs example: 100 USDT at +150% ROI = 150 USDT profit).
 *  - movePct is the favourable/unfavourable PRICE move in % for the chosen side
 *    (+ = price moves in your direction). Directional PnL = size x movePct / 100.
 *  - fundingRatePctPerHour is signed from the trader's point of view:
 *    negative = you PAY, positive = you RECEIVE. Funding = size x rate/100 x hours.
 *  - Fees are charged on position size (collateral x leverage) at open and at close.
 */

export type Side = "long" | "short";
export type Mode = "normal" | "hyper";

export const DOCS = {
  home: "https://hertzflow.gitbook.io/hertzflow-docs",
  hyperLev: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/hyper-lev",
  positionMgmt: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/position-management",
  lossRebate:
    "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/position-management#loss-rebate-normal-mode-only",
  liquidation: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/position-management#liquidation",
  fees: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/position-management#fee-structure",
  profitTiers: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/hyper-lev#profit-sharing-tiers",
  slRules: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/hyper-lev#stop-loss-requirements",
  leverage: "https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/hyper-lev#leverage-range",
  glossary: "https://hertzflow.gitbook.io/hertzflow-docs/tutorials/glossary",
  oracleApi: "https://hertzflow.gitbook.io/hertzflow-docs/tech-docs/api",
  app: "https://www.hertzflow.xyz/",
} as const;

/** Documented constants. */
export const RULES = {
  minCollateral: 10, // USDT, position-management "Order Parameters"
  minLeverage: 1.1,
  // Live HertzFlow trade panel (BTC/ETH/BNB/XAU) shows a 95x badge. Docs still
  // cite an example Hyper band of 85x–200x; when they conflict, follow the live max.
  sliderMaxLeverage: 95,
  normalFeeBpsMin: 4,
  normalFeeBpsMax: 6,
  hyperSlUpper: -30, // SL must be at or below -30% PnL
  hyperSlLower: -80, // SL must be at or above -80% PnL
  normalSlLower: -80, // Normal: single bound, >= -80% PnL
  tpMax: 2500, // TP/SL bounded between -80% and +2500% PnL
  liquidationFeeBps: 20,
  maxRebateFactorPct: 20,
  // Defaults (editable in Settings). Normal 50x and Hyper min 85x are docs examples
  // for majors; Hyper max follows the live 95x market badge, not the 200x docs example.
  exampleHyperMinSize: 750,
  exampleNormalMaxLeverage: 50,
  exampleHyperMinLeverage: 85,
  exampleHyperMaxLeverage: 95,
} as const;

export interface Tier {
  /** inclusive lower ROI bound (%) */
  from: number;
  /** upper ROI bound (%) ; Infinity for the last tier */
  to: number;
  keepFrom: number; // fraction kept at `from`
  keepTo: number; // fraction kept at `to`
  label: string;
}

/** Profit-sharing tiers exactly as documented ("You Keep" column). Linear inside ramp tiers. */
export const PROFIT_TIERS: Tier[] = [
  { from: 0, to: 1, keepFrom: 0.2, keepTo: 0.2, label: "0% – 1%: keep 20%" },
  { from: 1, to: 5, keepFrom: 0.2, keepTo: 0.5, label: "1% – 5%: keep 20% → 50% (linear)" },
  { from: 5, to: 100, keepFrom: 0.5, keepTo: 0.8, label: "5% – 100%: keep 50% → 80% (linear)" },
  { from: 100, to: 500, keepFrom: 0.8, keepTo: 0.8, label: "100% – 500%: keep 80%" },
  { from: 500, to: 2500, keepFrom: 0.8, keepTo: 0.9, label: "500% – 2,500%: keep 80% → 90% (linear)" },
  { from: 2500, to: Infinity, keepFrom: 0.9, keepTo: 0.9, label: "> 2,500%: keep 90%" },
];

/** Which tier an ROI falls in. Boundaries belong to the lower tier (curve is continuous, so it doesn't change the result). */
export function tierIndexForRoi(roiPct: number): number {
  if (!(roiPct > 0)) return 0;
  for (let i = 0; i < PROFIT_TIERS.length; i++) {
    if (roiPct <= PROFIT_TIERS[i].to) return i;
  }
  return PROFIT_TIERS.length - 1;
}

/** Fraction of a PROFIT the trader keeps in Hyper Lev at a given ROI (% of collateral). */
export function keepFraction(roiPct: number): number {
  if (!(roiPct > 0)) return PROFIT_TIERS[0].keepFrom;
  const t = PROFIT_TIERS[tierIndexForRoi(roiPct)];
  if (!isFinite(t.to) || t.keepFrom === t.keepTo) return t.keepFrom;
  const x = (roiPct - t.from) / (t.to - t.from);
  return t.keepFrom + (t.keepTo - t.keepFrom) * x;
}

export interface Inputs {
  side: Side;
  collateral: number; // USDT
  leverage: number;
  /** expected favourable price move in % (negative = against you) */
  movePct: number;
  holdHours: number;
  /** signed, trader POV: negative = you pay */
  fundingRatePctPerHour: number;
  /** stop loss as PnL % of collateral (negative), or null = none */
  slPnlPct: number | null;
  /** take profit as PnL % of collateral (positive), or null = none */
  tpPnlPct: number | null;
  /** Normal open AND close fee, each, in bps of size (docs: 4–6) */
  normalFeeBps: number;
  /** optional Normal loss rebate (opened on weaker OI side) */
  rebateEnabled: boolean;
  rebateFactorPct: number; // 0–20
  /** market-specific settings (docs examples + live 95x Hyper/slider cap by default) */
  hyperMinSize: number;
  hyperMinLeverage: number;
  hyperMaxLeverage: number;
  normalMaxLeverage: number;
}

export const DEFAULT_INPUTS: Inputs = {
  side: "long",
  collateral: 100,
  leverage: 10,
  movePct: 0.09,
  holdHours: 1,
  fundingRatePctPerHour: -0.004,
  slPnlPct: -50,
  tpPnlPct: null,
  normalFeeBps: 5,
  rebateEnabled: false,
  rebateFactorPct: 10,
  hyperMinSize: RULES.exampleHyperMinSize,
  hyperMinLeverage: RULES.exampleHyperMinLeverage,
  hyperMaxLeverage: RULES.exampleHyperMaxLeverage,
  normalMaxLeverage: RULES.exampleNormalMaxLeverage,
};

export type CheckLevel = "ok" | "warn" | "fail" | "info";
export interface Check {
  id: string;
  level: CheckLevel;
  title: string;
  detail: string;
}

export interface ModeResult {
  mode: Mode;
  size: number;
  /** effective price move used (after TP/SL/liquidation capping), % */
  effectiveMovePct: number;
  exitReason: "expected" | "tp" | "sl" | "liquidation";
  grossPnl: number; // directional
  roiGrossPct: number; // gross / collateral
  openFee: number; // positive numbers = cost
  closeFee: number;
  fees: number;
  profitShare: number; // cost (Hyper only)
  keepPct: number | null; // Hyper only, 0–100
  tierLabel: string | null;
  funding: number; // signed (negative = cost)
  rebate: number; // >= 0 (Normal only)
  liquidationFee: number;
  netPnl: number;
  roiNetPct: number;
  checks: Check[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function positionSize(collateral: number, leverage: number): number {
  return collateral * leverage;
}

/** Approximate liquidation distance, % price move against you ≈ 1 / leverage. Excludes maintenance margin and fees. */
export function approxLiqDistancePct(leverage: number): number {
  return leverage > 0 ? 100 / leverage : Infinity;
}

export function approxLiqPrice(entry: number, leverage: number, side: Side): number {
  const d = approxLiqDistancePct(leverage) / 100;
  return side === "long" ? entry * (1 - d) : entry * (1 + d);
}

/** Price move (%) for the chosen side that produces a PnL% on collateral. */
export function pnlPctToMovePct(pnlPct: number, leverage: number): number {
  return pnlPct / leverage;
}

/** Signed favourable move % from a target price. */
export function targetToMovePct(entry: number, target: number, side: Side): number {
  if (!(entry > 0)) return 0;
  const raw = (target / entry - 1) * 100;
  return side === "long" ? raw : -raw;
}

/** Price at which a favourable move % lands. */
export function movePctToPrice(entry: number, movePct: number, side: Side): number {
  const m = movePct / 100;
  return side === "long" ? entry * (1 + m) : entry * (1 - m);
}

/** Apply TP / SL / liquidation to the expected move. */
export function resolveExit(
  inp: Pick<Inputs, "movePct" | "leverage" | "slPnlPct" | "tpPnlPct">,
): { movePct: number; reason: ModeResult["exitReason"] } {
  const pnlPct = inp.movePct * inp.leverage;
  if (inp.tpPnlPct != null && inp.tpPnlPct > 0 && pnlPct >= inp.tpPnlPct) {
    return { movePct: pnlPctToMovePct(inp.tpPnlPct, inp.leverage), reason: "tp" };
  }
  if (inp.slPnlPct != null && inp.slPnlPct < 0 && pnlPct <= inp.slPnlPct) {
    return { movePct: pnlPctToMovePct(inp.slPnlPct, inp.leverage), reason: "sl" };
  }
  if (pnlPct <= -100) {
    return { movePct: -approxLiqDistancePct(inp.leverage), reason: "liquidation" };
  }
  return { movePct: inp.movePct, reason: "expected" };
}

function baseChecks(inp: Inputs, mode: Mode, size: number): Check[] {
  const checks: Check[] = [];
  if (inp.collateral < RULES.minCollateral) {
    checks.push({
      id: "collateral",
      level: "fail",
      title: "Collateral too small",
      detail: `${inp.collateral} USDT is below the ${RULES.minCollateral} USDT minimum`,
    });
  }
  if (mode === "normal") {
    if (inp.leverage > inp.normalMaxLeverage) {
      checks.push({
        id: "leverage",
        level: "warn",
        title: "Leverage above Normal cap",
        detail: `${fmtLev(inp.leverage)} is above the ${fmtLev(inp.normalMaxLeverage)} Normal cap (docs example for majors; live market max is 95x)`,
      });
    } else {
      checks.push({
        id: "leverage",
        level: "ok",
        title: "Leverage OK",
        detail: `${fmtLev(inp.leverage)} within ${fmtLev(RULES.minLeverage)} – ${fmtLev(inp.normalMaxLeverage)} (docs example for majors; live market max is 95x)`,
      });
    }
    if (inp.slPnlPct == null) {
      checks.push({ id: "sl", level: "info", title: "SL optional", detail: "Normal mode lets you trade without a stop loss" });
    } else if (inp.slPnlPct < RULES.normalSlLower) {
      checks.push({
        id: "sl",
        level: "fail",
        title: "SL beyond −80%",
        detail: `${inp.slPnlPct}% PnL is past Normal’s −80% bound`,
      });
    } else {
      checks.push({
        id: "sl",
        level: "ok",
        title: "SL optional",
        detail: `${fmtPct(inp.slPnlPct, 0)} PnL is inside Normal’s −80% cap`,
      });
    }
    checks.push(
      inp.rebateEnabled
        ? {
            id: "rebate",
            level: "info",
            title: "Loss rebate on",
            detail: `${inp.rebateFactorPct}% × collateral, only if opened on the weaker OI side and closed at a loss`,
          }
        : {
            id: "rebate",
            level: "info",
            title: "Loss rebate omitted",
            detail: "up to 20% of collateral, only if opened on the weaker OI side",
          },
    );
  } else {
    checks.push(
      size >= inp.hyperMinSize
        ? {
            id: "minSize",
            level: "ok",
            title: "Min size passes",
            detail: `${fmtNum(size, 0)} ≥ ${fmtNum(inp.hyperMinSize, 0)} USDT (market-specific; docs example 750)`,
          }
        : {
            id: "minSize",
            level: "fail",
            title: "Below min size",
            detail: `${fmtNum(size, 0)} < ${fmtNum(inp.hyperMinSize, 0)} USDT (market-specific; docs example 750)`,
          },
    );
    if (inp.slPnlPct == null) {
      checks.push({
        id: "sl",
        level: "fail",
        title: "SL required",
        detail: "Hyper Lev rejects orders without a stop loss between −80% and −30% PnL",
      });
    } else if (inp.slPnlPct > RULES.hyperSlUpper || inp.slPnlPct < RULES.hyperSlLower) {
      checks.push({
        id: "sl",
        level: "fail",
        title: "SL band fails",
        detail: `${fmtPct(inp.slPnlPct, 0)} PnL is outside the mandatory −80% to −30% range`,
      });
    } else {
      checks.push({
        id: "sl",
        level: "ok",
        title: "SL band passes",
        detail: `${fmtPct(inp.slPnlPct, 0)} PnL is inside the mandatory −80% to −30% range`,
      });
    }
    if (inp.leverage < inp.hyperMinLeverage || inp.leverage > inp.hyperMaxLeverage) {
      checks.push({
        id: "leverage",
        level: "warn",
        title: "Leverage outside Hyper Lev range",
        detail: `${fmtLev(inp.leverage)} vs ${fmtLev(inp.hyperMinLeverage)} – ${fmtLev(inp.hyperMaxLeverage)} (Hyper Lev band; live max 95x, check the app)`,
      });
    } else {
      checks.push({
        id: "leverage",
        level: "ok",
        title: "Leverage in range",
        detail: `${fmtLev(inp.leverage)} within ${fmtLev(inp.hyperMinLeverage)} – ${fmtLev(inp.hyperMaxLeverage)} (Hyper Lev band; live max 95x)`,
      });
    }
    checks.push({ id: "market", level: "info", title: "Market order only", detail: "no limit orders; collateral withdrawal disabled" });
  }
  return checks;
}

/** Compute one mode. Pass `forceMovePct` to evaluate a scenario (e.g. SL hit) instead of the expected move. */
export function computeMode(inp: Inputs, mode: Mode, forceMovePct?: number): ModeResult {
  const size = positionSize(inp.collateral, inp.leverage);
  let effectiveMovePct: number;
  let exitReason: ModeResult["exitReason"];
  if (forceMovePct !== undefined) {
    effectiveMovePct = forceMovePct;
    exitReason = "sl";
  } else {
    const ex = resolveExit(inp);
    effectiveMovePct = ex.movePct;
    exitReason = ex.reason;
  }

  const liquidated = exitReason === "liquidation";
  const grossPnl = liquidated ? -inp.collateral : (size * effectiveMovePct) / 100;
  const roiGrossPct = inp.collateral > 0 ? (grossPnl / inp.collateral) * 100 : 0;
  const funding = (size * inp.fundingRatePctPerHour * inp.holdHours) / 100;
  const liquidationFee = liquidated ? (size * RULES.liquidationFeeBps) / 10_000 : 0;

  let openFee = 0;
  let closeFee = 0;
  let profitShare = 0;
  let keepPct: number | null = null;
  let tierLabel: string | null = null;
  let rebate = 0;

  if (mode === "normal") {
    openFee = (size * inp.normalFeeBps) / 10_000;
    closeFee = liquidated ? 0 : (size * inp.normalFeeBps) / 10_000;
  } else {
    // Profit share on gross directional PnL only; nothing on losses (docs FAQ).
    const k = keepFraction(roiGrossPct);
    keepPct = k * 100;
    tierLabel = PROFIT_TIERS[tierIndexForRoi(roiGrossPct)].label;
    if (grossPnl > 0) profitShare = grossPnl * (1 - k);
  }

  const fees = openFee + closeFee;
  let net = grossPnl - fees - profitShare + funding - liquidationFee;

  if (mode === "normal" && inp.rebateEnabled && net < 0 && !liquidated) {
    const accrued = inp.collateral * (Math.min(Math.max(inp.rebateFactorPct, 0), RULES.maxRebateFactorPct) / 100);
    rebate = Math.min(accrued, -net); // at most back to break-even
    net += rebate;
  }
  // You can't lose more than your collateral.
  if (net < -inp.collateral) net = -inp.collateral;

  return {
    mode,
    size,
    effectiveMovePct,
    exitReason,
    grossPnl,
    roiGrossPct,
    openFee,
    closeFee,
    fees,
    profitShare,
    keepPct,
    tierLabel,
    funding,
    rebate,
    liquidationFee,
    netPnl: net,
    roiNetPct: inp.collateral > 0 ? (net / inp.collateral) * 100 : 0,
    checks: baseChecks(inp, mode, size),
  };
}

export interface Verdict {
  winner: Mode | "tie";
  diff: number;
  headline: string;
  reason: string;
  hyperBlocked: boolean;
}

export function verdict(n: ModeResult, h: ModeResult): Verdict {
  const hyperBlocked = h.checks.some((c) => c.level === "fail");
  const nn = r2(n.netPnl);
  const hn = r2(h.netPnl);
  const diff = Math.abs(hn - nn);
  const roi = fmtPct(h.roiGrossPct, 2);
  if (Math.abs(hn - nn) < 0.005) {
    return {
      winner: "tie",
      diff: 0,
      headline: "Both modes net about the same",
      reason: `Normal’s ${fmtNum(n.fees)} USDT fees roughly equal Hyper Lev’s ${fmtNum(h.profitShare)} USDT profit share at ${roi} ROI.`,
      hyperBlocked,
    };
  }
  if (hn > nn) {
    const why =
      h.grossPnl > 0
        ? `Normal’s ${fmtNum(n.fees)} USDT round-trip fees cost more than Hyper Lev’s ${fmtNum(h.profitShare)} USDT profit share (keep ${fmtNum(h.keepPct ?? 0, 0)}% at ${roi} ROI).`
        : `On a losing trade Hyper Lev charges no profit share and no open/close fee, saving Normal’s ${fmtNum(n.fees)} USDT fees.`;
    return {
      winner: "hyper",
      diff,
      headline: hyperBlocked ? "Hyper Lev nets more, but fails a rule" : `Hyper Lev nets ${fmtNum(diff)} USDT more`,
      reason: `${why} Net: Hyper ${fmtSigned(hn)} vs Normal ${fmtSigned(nn)} USDT.`,
      hyperBlocked,
    };
  }
  return {
    winner: "normal",
    diff,
    headline: `Normal nets ${fmtNum(diff)} USDT more`,
    reason: `Hyper Lev’s ${fmtNum(h.profitShare)} USDT profit share (keep ${fmtNum(h.keepPct ?? 0, 0)}% at ${roi} ROI) costs more than Normal’s ${fmtNum(n.fees)} USDT round-trip fees${n.rebate > 0 ? ` (after a ${fmtNum(n.rebate)} USDT loss rebate)` : ""}. Net: Normal ${fmtSigned(nn)} vs Hyper ${fmtSigned(hn)} USDT.`,
    hyperBlocked,
  };
}

/** Full comparison: expected outcome + SL-hit scenario for both modes. */
export function compare(inp: Inputs) {
  const normal = computeMode(inp, "normal");
  const hyper = computeMode(inp, "hyper");
  const slMove = inp.slPnlPct != null ? pnlPctToMovePct(inp.slPnlPct, inp.leverage) : null;
  const slNormal = slMove != null ? computeMode(inp, "normal", slMove) : null;
  const slHyper = slMove != null ? computeMode(inp, "hyper", slMove) : null;
  return { normal, hyper, verdict: verdict(normal, hyper), slNormal, slHyper, slMovePct: slMove };
}

/* ---------- formatting helpers (pure) ---------- */
export function fmtNum(n: number, dp = 2): string {
  if (!isFinite(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
export function fmtSigned(n: number, dp = 2): string {
  const v = Math.abs(n) < 0.5 * 10 ** -dp ? 0 : n;
  return (v > 0 ? "+" : v < 0 ? "−" : "") + fmtNum(Math.abs(v), dp);
}
export function fmtPct(n: number, dp = 2): string {
  return fmtSigned(n, dp) + "%";
}
export function fmtLev(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)}x`;
}
/** Sensible decimals for a price of any magnitude (BTC vs PEPE). */
export function priceDp(p: number): number {
  if (p >= 1000) return 2;
  if (p >= 1) return 4;
  if (p >= 0.01) return 6;
  return 10;
}
export function fmtPrice(p: number): string {
  return fmtNum(p, priceDp(p));
}


/* ---------- planner helpers (risk, size-from-risk, payoff) ---------- */

export interface RiskReward {
  /** Reward ÷ risk using price-move distance. Null if there is no SL or no favourable reward. */
  ratio: number | null;
  riskMovePct: number | null;
  rewardMovePct: number | null;
  rewardSource: "tp" | "expected" | null;
  slPrice: number | null;
  rewardPrice: number | null;
}

/** Risk/reward from the planned SL vs TP (or the expected move if no TP is set). */
export function riskReward(
  inp: Pick<Inputs, "side" | "leverage" | "slPnlPct" | "tpPnlPct" | "movePct">,
  entry: number | null,
): RiskReward {
  const empty: RiskReward = { ratio: null, riskMovePct: null, rewardMovePct: null, rewardSource: null, slPrice: null, rewardPrice: null };
  if (inp.slPnlPct == null || !(inp.slPnlPct < 0) || !(inp.leverage > 0)) return empty;
  const riskMovePct = Math.abs(pnlPctToMovePct(inp.slPnlPct, inp.leverage));
  if (!(riskMovePct > 0)) return empty;
  let rewardMovePct: number;
  let rewardSource: "tp" | "expected";
  if (inp.tpPnlPct != null && inp.tpPnlPct > 0) {
    rewardMovePct = pnlPctToMovePct(inp.tpPnlPct, inp.leverage);
    rewardSource = "tp";
  } else if (inp.movePct > 0) {
    rewardMovePct = inp.movePct;
    rewardSource = "expected";
  } else {
    return { ...empty, riskMovePct, slPrice: entry && entry > 0 ? movePctToPrice(entry, -riskMovePct, inp.side) : null };
  }
  const slPrice = entry && entry > 0 ? movePctToPrice(entry, -riskMovePct, inp.side) : null;
  const rewardPrice = entry && entry > 0 ? movePctToPrice(entry, rewardMovePct, inp.side) : null;
  return { ratio: rewardMovePct / riskMovePct, riskMovePct, rewardMovePct, rewardSource, slPrice, rewardPrice };
}

/**
 * Collateral needed so that a stop-loss of `slPnlPct` (negative % of collateral)
 * loses about `riskUsdt` USDT. Ignores fees; traders can trim in Settings.
 */
export function collateralFromRisk(riskUsdt: number, slPnlPct: number): number | null {
  if (!(riskUsdt > 0) || !(slPnlPct < 0)) return null;
  const frac = Math.abs(slPnlPct) / 100;
  if (!(frac > 0)) return null;
  return riskUsdt / frac;
}

export interface PayoffPoint {
  price: number;
  movePct: number;
  normal: number;
  hyper: number;
}

/** Net PnL of both modes across a price range around entry, applying the plan's TP / SL / liquidation. */
export function payoffSeries(inp: Inputs, entry: number, count = 81): PayoffPoint[] {
  if (!(entry > 0) || count < 3) return [];
  const liq = approxLiqPrice(entry, inp.leverage, inp.side);
  const sl = inp.slPnlPct != null ? movePctToPrice(entry, pnlPctToMovePct(inp.slPnlPct, inp.leverage), inp.side) : null;
  const tp = inp.tpPnlPct != null ? movePctToPrice(entry, pnlPctToMovePct(inp.tpPnlPct, inp.leverage), inp.side) : null;
  const target = movePctToPrice(entry, inp.movePct, inp.side);
  const anchors = [entry, liq, sl, tp, target].filter((p): p is number => p != null && isFinite(p) && p > 0);
  const minA = Math.min(...anchors);
  const maxA = Math.max(...anchors);
  const span = Math.max(maxA - minA, entry * 0.01);
  const pad = span * 0.3;
  const lo = Math.max(entry * 0.0001, minA - pad);
  const hi = maxA + pad;
  const prices: number[] = [];
  for (let i = 0; i < count; i++) prices.push(lo + ((hi - lo) * i) / (count - 1));
  for (const a of anchors) {
    if (a >= lo && a <= hi) prices.push(a);
  }
  prices.sort((a, b) => a - b);
  const uniq: number[] = [];
  const eps = (hi - lo) / 20_000;
  for (const p of prices) {
    if (!uniq.length || Math.abs(uniq[uniq.length - 1] - p) > eps) uniq.push(p);
  }
  return uniq.map((price) => {
    const movePct = targetToMovePct(entry, price, inp.side);
    const next = { ...inp, movePct };
    return {
      price,
      movePct,
      normal: computeMode(next, "normal").netPnl,
      hyper: computeMode(next, "hyper").netPnl,
    };
  });
}
