/** Hertz AI helpers. No secrets here — the API key stays in env vars on the server. */

export interface AiPlanContext {
  symbol: string;
  side: "long" | "short" | string;
  leverage: number;
  collateral: number;
  entry: number | null;
  movePct: number;
  slPnlPct: number | null;
  tpPnlPct: number | null;
  slPrice: number | null;
  tpPrice: number | null;
  liqPrice: number | null;
  targetPrice: number | null;
  size: number;
  riskReward: number | null;
  normalNet: number | null;
  hyperNet: number | null;
}

export function aiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

/** Defaults point at Groq's free OpenAI-compatible API. Override with OPENAI_BASE_URL / OPENAI_MODEL for any other provider. */
export const DEFAULT_AI_BASE_URL = "https://api.groq.com/openai/v1";
export const DEFAULT_AI_MODEL = "openai/gpt-oss-120b";

export function aiModel(): string {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_AI_MODEL;
}

export function aiBaseUrl(): string {
  const raw = process.env.OPENAI_BASE_URL?.trim() || DEFAULT_AI_BASE_URL;
  return raw.replace(/\/+$/, "");
}

/** gpt-oss models on Groq think before answering; "low" keeps replies fast and inside the free token limits. */
export function aiExtraParams(model: string): Record<string, unknown> {
  return /(^|\/)gpt-oss/i.test(model) ? { reasoning_effort: "low" } : {};
}

function num(n: number | null | undefined, dp = 2): string {
  if (n == null || !isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: 0 });
}

export function formatPlanContext(plan: AiPlanContext | null): string {
  if (!plan) return "The trader has not loaded a plan yet.";
  return [
    `Market: ${plan.symbol}`,
    `Side: ${plan.side}`,
    `Oracle / entry price: ${num(plan.entry, 6)}`,
    `Collateral: ${num(plan.collateral)} USDT`,
    `Leverage: ${num(plan.leverage, 1)}x`,
    `Position size: ${num(plan.size)} USDT`,
    `Expected move: ${num(plan.movePct, 4)}% (in their favour if positive)`,
    `Target price: ${num(plan.targetPrice, 6)}`,
    `Stop loss: ${plan.slPnlPct == null ? "not set" : `${num(plan.slPnlPct, 2)}% PnL`}${plan.slPrice != null ? ` at ${num(plan.slPrice, 6)}` : ""}`,
    `Take profit: ${plan.tpPnlPct == null ? "not set" : `${num(plan.tpPnlPct, 2)}% PnL`}${plan.tpPrice != null ? ` at ${num(plan.tpPrice, 6)}` : ""}`,
    `Approx. liquidation: ${num(plan.liqPrice, 6)}`,
    `Risk/reward: ${plan.riskReward == null ? "n/a (needs a stop loss)" : `${num(plan.riskReward, 2)}R`}`,
    `Planner net at the expected move — Normal: ${num(plan.normalNet)} USDT, Hyper Lev: ${num(plan.hyperNet)} USDT`,
  ].join("\n");
}

export function buildSystemPrompt(plan: AiPlanContext | null, marketBlock = ""): string {
  return `You are Hertz AI, a friendly in-app assistant inside FlowPlan, an unofficial community trade planner for HertzFlow (RFQ perps on BNB Chain, USDT collateral). You were added by @emnirex / Hertzflow Africa. You are not an official HertzFlow employee and you are not financial advice.

Be clear and concise, as if talking to a beginner who uses Windows, VS Code and Rabby. Use short paragraphs or bullets. If you are unsure, say so and point them to the official app (https://www.hertzflow.xyz/) or docs (https://hertzflow.gitbook.io/hertzflow-docs). Never tell someone to place a trade, never ask for a seed phrase, private key, or API key, and never pretend you can execute orders.

Facts about HertzFlow and FlowPlan you should prefer:
- Markets FlowPlan currently plans: BTC/USD, ETH/USD, BNB/USD, XAU/USD. The live HertzFlow trade panel shows a 95x max badge on these. Staging or docs may mention more markets or a higher Hyper Lev example (85x–200x); when docs and the live app disagree, follow the live 95x cap.
- Two modes: Normal (about 4–6 bps open and close fees, optional SL ≥ −80% PnL, limit orders allowed, optional loss rebate on the weaker OI side) and Hyper Lev (0% open/close fees, tiered profit share on wins, nothing extra on losses, market orders only, mandatory SL between −80% and −30% PnL, often a higher min leverage around 85x and a min size such as 750 USDT notional — market-specific).
- Default planner ranges: Normal 1.1x–50x (docs example for majors), Hyper Lev 85x–95x, slider capped at 95x.
- Size = collateral × leverage. ROI is on collateral, not on position size. Liquidation distance is roughly 1 / leverage (approximate).
- FlowPlan estimates omit price impact, slippage, and maintenance margin. Price charts are reference candles (Binance for crypto, COMEX gold / Yahoo GC=F for XAU), not the HertzFlow oracle.
- Connect Wallet in FlowPlan is read-only (Rabby / browser wallets, BNB Smart Chain, USDT and BNB balances). It never asks the user to sign or send.

Current trade plan in the planner (use this when the question is about "this trade", "my plan", risk, or which mode is better):
${formatPlanContext(plan)}
${marketBlock ? `\n${marketBlock}\n` : ""}`;
}

export type ChatRole = "user" | "assistant";
export interface ChatMessage { role: ChatRole; content: string }

/** Keep the request small and safe before it is sent to the model. */
export function sanitizeMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") continue;
    const text = content.trim().slice(0, 2000);
    if (!text) continue;
    out.push({ role, content: text });
    if (out.length >= 16) break;
  }
  return out;
}

export function sanitizePlan(raw: unknown): AiPlanContext | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const n = (v: unknown): number | null => (typeof v === "number" && isFinite(v) ? v : null);
  const symbol = typeof o.symbol === "string" && o.symbol.trim() ? o.symbol.trim().slice(0, 24) : "BTC/USD";
  const side = o.side === "short" ? "short" : "long";
  return {
    symbol,
    side,
    leverage: n(o.leverage) ?? 10,
    collateral: n(o.collateral) ?? 0,
    entry: n(o.entry),
    movePct: n(o.movePct) ?? 0,
    slPnlPct: n(o.slPnlPct),
    tpPnlPct: n(o.tpPnlPct),
    slPrice: n(o.slPrice),
    tpPrice: n(o.tpPrice),
    liqPrice: n(o.liqPrice),
    targetPrice: n(o.targetPrice),
    size: n(o.size) ?? 0,
    riskReward: n(o.riskReward),
    normalNet: n(o.normalNet),
    hyperNet: n(o.hyperNet),
  };
}
