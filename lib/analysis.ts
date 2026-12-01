/**
 * Saved chart analyses (localStorage).
 * Build / parse / add / remove are pure and unit-tested. Storage is browser-only.
 */
import { DEFAULT_INPUTS, type Inputs, type Side } from "./calc";
import { CANDLE_INTERVALS, DEFAULT_MARKET, isTradedSymbol, type CandleInterval } from "./markets";
import type { ShareablePlan } from "./plan";

export const ANALYSES_KEY = "flowplan.analyses.v1";
export const MAX_ANALYSES = 40;

export interface AnalysisLevels {
  entry: number | null;
  tp: number | null;
  sl: number | null;
  liq: number | null;
}

export interface ChartAnalysis {
  id: string;
  title: string;
  notes: string;
  snapshotUrl: string | null;
  symbol: string;
  interval: CandleInterval;
  side: Side;
  leverage: number;
  levels: AnalysisLevels;
  plan: ShareablePlan;
  savedAt: number;
}

export type BuildAnalysisError = "market" | "interval" | "snapshot";

export type BuildAnalysisResult =
  | { ok: true; analysis: ChartAnalysis }
  | { ok: false; error: BuildAnalysisError };

const INPUT_KEYS = Object.keys(DEFAULT_INPUTS) as (keyof Inputs)[];

export function isCandleInterval(s: string): s is CandleInterval {
  return (CANDLE_INTERVALS as readonly string[]).includes(s);
}

export function defaultAnalysisTitle(symbol: string, interval: string, side: string): string {
  return `${symbol} ${interval} ${side}`;
}

export function newAnalysisId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Accept only http(s) TradingView links. Empty input is fine (returns null). */
export function normalizeSnapshotUrl(raw: string): { ok: true; url: string | null } | { ok: false } {
  const s = raw.trim();
  if (!s) return { ok: true, url: null };
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return { ok: false };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false };
  const host = url.hostname.toLowerCase();
  const allowed = host === "tradingview.com" || host.endsWith(".tradingview.com");
  if (!allowed) return { ok: false };
  url.protocol = "https:";
  return { ok: true, url: url.toString() };
}

function finiteOrNull(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) && n > 0 ? n : null;
}

function parseInputs(raw: unknown): Inputs {
  const inputs: Inputs = { ...DEFAULT_INPUTS };
  if (!raw || typeof raw !== "object") return inputs;
  const patch = raw as Record<string, unknown>;
  for (const k of INPUT_KEYS) {
    if (!(k in patch)) continue;
    const v = patch[k];
    if (k === "side") {
      if (v === "long" || v === "short") inputs.side = v;
      continue;
    }
    if (k === "slPnlPct" || k === "tpPnlPct") {
      inputs[k] = v == null ? null : typeof v === "number" && isFinite(v) ? v : inputs[k];
      continue;
    }
    if (k === "rebateEnabled") {
      inputs.rebateEnabled = Boolean(v);
      continue;
    }
    if (typeof v === "number" && isFinite(v)) (inputs[k] as number) = v;
  }
  return inputs;
}

function parsePlan(raw: unknown, symbol: string): ShareablePlan {
  if (!raw || typeof raw !== "object") {
    return { symbol, inputs: { ...DEFAULT_INPUTS }, moveMode: "pct", target: null };
  }
  const o = raw as Record<string, unknown>;
  const sym = typeof o.symbol === "string" && isTradedSymbol(o.symbol) ? o.symbol : symbol;
  const moveMode: "pct" | "price" = o.moveMode === "price" ? "price" : "pct";
  const target = typeof o.target === "number" && isFinite(o.target) ? o.target : null;
  return { symbol: sym, inputs: parseInputs(o.inputs), moveMode, target };
}

export function parseAnalysis(raw: unknown): ChartAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return null;
  const symbol = typeof o.symbol === "string" && isTradedSymbol(o.symbol) ? o.symbol : null;
  if (!symbol) return null;
  if (typeof o.interval !== "string" || !isCandleInterval(o.interval)) return null;
  const side: Side | null = o.side === "long" || o.side === "short" ? o.side : null;
  if (!side) return null;
  const leverage = Number(o.leverage);
  if (!(leverage > 0) || !isFinite(leverage)) return null;
  const levelsRaw = o.levels && typeof o.levels === "object" ? (o.levels as Record<string, unknown>) : {};
  const title = typeof o.title === "string" && o.title.trim() ? o.title.trim() : defaultAnalysisTitle(symbol, o.interval, side);
  const notes = typeof o.notes === "string" ? o.notes : "";
  let snapshotUrl: string | null = null;
  if (typeof o.snapshotUrl === "string" && o.snapshotUrl.trim()) {
    const snap = normalizeSnapshotUrl(o.snapshotUrl);
    if (snap.ok) snapshotUrl = snap.url;
  }
  const savedAt = typeof o.savedAt === "number" && isFinite(o.savedAt) ? o.savedAt : 0;
  return {
    id: o.id,
    title,
    notes,
    snapshotUrl,
    symbol,
    interval: o.interval,
    side,
    leverage,
    levels: {
      entry: finiteOrNull(levelsRaw.entry),
      tp: finiteOrNull(levelsRaw.tp),
      sl: finiteOrNull(levelsRaw.sl),
      liq: finiteOrNull(levelsRaw.liq),
    },
    plan: parsePlan(o.plan, symbol),
    savedAt,
  };
}

export function parseAnalyses(raw: unknown): ChartAnalysis[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(parseAnalysis).filter((a): a is ChartAnalysis => a != null);
}

export function buildAnalysis(input: {
  title?: string;
  notes?: string;
  snapshotUrl?: string;
  symbol: string;
  interval: string;
  plan: ShareablePlan;
  levels: AnalysisLevels;
  now?: number;
  id?: string;
}): BuildAnalysisResult {
  if (!isTradedSymbol(input.symbol)) return { ok: false, error: "market" };
  if (!isCandleInterval(input.interval)) return { ok: false, error: "interval" };
  const snap = normalizeSnapshotUrl(input.snapshotUrl ?? "");
  if (!snap.ok) return { ok: false, error: "snapshot" };
  const side: Side = input.plan.inputs.side === "short" ? "short" : "long";
  const leverage = input.plan.inputs.leverage;
  const title = (input.title ?? "").trim() || defaultAnalysisTitle(input.symbol, input.interval, side);
  return {
    ok: true,
    analysis: {
      id: input.id ?? newAnalysisId(),
      title,
      notes: (input.notes ?? "").trim(),
      snapshotUrl: snap.url,
      symbol: input.symbol,
      interval: input.interval,
      side,
      leverage,
      levels: {
        entry: finiteOrNull(input.levels.entry),
        tp: finiteOrNull(input.levels.tp),
        sl: finiteOrNull(input.levels.sl),
        liq: finiteOrNull(input.levels.liq),
      },
      plan: {
        symbol: isTradedSymbol(input.plan.symbol) ? input.plan.symbol : input.symbol,
        inputs: { ...DEFAULT_INPUTS, ...input.plan.inputs, side, leverage },
        moveMode: input.plan.moveMode === "price" ? "price" : "pct",
        target: input.plan.target != null && isFinite(input.plan.target) ? input.plan.target : null,
      },
      savedAt: input.now ?? Date.now(),
    },
  };
}

export function addAnalysis(list: ChartAnalysis[], item: ChartAnalysis, max = MAX_ANALYSES): ChartAnalysis[] {
  return [item, ...list.filter((a) => a.id !== item.id)].slice(0, max);
}

export function removeAnalysis(list: ChartAnalysis[], id: string): ChartAnalysis[] {
  return list.filter((a) => a.id !== id);
}

export function fmtAnalysisTime(ms: number): string {
  const d = new Date(ms);
  if (!isFinite(d.getTime())) return "";
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date}, ${time} Africa/Lagos`;
}

export function loadAnalyses(): ChartAnalysis[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ANALYSES_KEY);
    if (!raw) return [];
    return parseAnalyses(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function persistAnalyses(list: ChartAnalysis[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ANALYSES_KEY, JSON.stringify(list));
  } catch {
    /* quota or private mode */
  }
}
