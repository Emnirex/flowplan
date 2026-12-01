/**
 * Share-link encoding and the saved-plans journal (localStorage).
 * Encode/decode are pure and unit-tested. Storage helpers are browser-only.
 */
import { DEFAULT_INPUTS, fmtLev, type Inputs } from "./calc";
import { DEFAULT_MARKET, isTradedSymbol } from "./markets";

export const JOURNAL_KEY = "flowplan.journal.v1";

export interface ShareablePlan {
  symbol: string;
  inputs: Inputs;
  moveMode: "pct" | "price";
  target: number | null;
}

export interface SavedPlan extends ShareablePlan {
  id: string;
  name: string;
  savedAt: number;
}

const INPUT_KEYS = Object.keys(DEFAULT_INPUTS) as (keyof Inputs)[];

function b64urlEncode(s: string): string {
  // Prefer the browser path in the client bundle. Webpack may define Buffer without base64url.
  if (typeof window === "undefined") return Buffer.from(s, "utf8").toString("base64url");
  const b64 = btoa(unescape(encodeURIComponent(s)));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(s: string): string {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  if (typeof window === "undefined") return Buffer.from(b64, "base64").toString("utf8");
  return decodeURIComponent(escape(atob(b64)));
}

/** Compact JSON payload for ?plan= */
export function encodeSharePlan(plan: ShareablePlan): string {
  const o: Record<string, unknown> = { s: plan.symbol, m: plan.moveMode };
  if (plan.target != null) o.t = plan.target;
  const inp: Record<string, unknown> = {};
  for (const k of INPUT_KEYS) {
    const v = plan.inputs[k];
    if (v !== DEFAULT_INPUTS[k]) inp[k] = v;
  }
  if (Object.keys(inp).length) o.i = inp;
  return b64urlEncode(JSON.stringify(o));
}

export function decodeSharePlan(raw: string): ShareablePlan | null {
  try {
    const o = JSON.parse(b64urlDecode(raw)) as { s?: unknown; m?: unknown; t?: unknown; i?: unknown };
    if (!o || typeof o !== "object") return null;
    const symbol = typeof o.s === "string" && isTradedSymbol(o.s) ? o.s : DEFAULT_MARKET;
    const moveMode: "pct" | "price" = o.m === "price" ? "price" : "pct";
    const target = typeof o.t === "number" && isFinite(o.t) ? o.t : null;
    const patch = o.i && typeof o.i === "object" ? (o.i as Record<string, unknown>) : {};
    const inputs: Inputs = { ...DEFAULT_INPUTS };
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
    return { symbol, inputs, moveMode, target };
  } catch {
    return null;
  }
}

export function loadJournal(): SavedPlan[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(JOURNAL_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.filter((p) => p && typeof p === "object" && typeof (p as SavedPlan).id === "string") as SavedPlan[];
  } catch {
    return [];
  }
}

export function persistJournal(plans: SavedPlan[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(plans));
}

export function newPlanId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function defaultPlanName(plan: ShareablePlan): string {
  return `${plan.symbol} ${fmtLev(plan.inputs.leverage)} ${plan.inputs.side}`;
}

/** Save the current setup to the on-device journal (newest first, cap 40). */
export function savePlanToJournal(current: ShareablePlan, name?: string): SavedPlan {
  const list = loadJournal();
  const label = (name ?? "").trim() || defaultPlanName(current);
  const next: SavedPlan = {
    ...current,
    id: newPlanId(),
    name: label,
    savedAt: Date.now(),
    inputs: { ...current.inputs },
  };
  persistJournal([next, ...list].slice(0, 40));
  return next;
}
