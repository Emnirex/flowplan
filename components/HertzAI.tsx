"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AiPlanContext, ChatMessage } from "@/lib/ai";
import { ATTRIBUTION, DISCLAIMER, PART_ENDPOINT_LIST, buildBrief, fPct, fUsd, ruleAnswer, type Intent } from "@/lib/brief";
import { PART_LABEL, type CmcSnapshot, type PartKey } from "@/lib/cmc";

interface CmcState { configured: boolean; available: boolean; message: string | null; snapshot: CmcSnapshot | null }
interface UiMsg extends ChatMessage { meta?: string; tag?: string }

const QUICK: { label: string; intent: Intent; prompt: string }[] = [
  { label: "What's moving?", intent: "moving", prompt: "What's moving in the market right now? Use the CMC data." },
  { label: "Review my plan", intent: "review", prompt: "Review my current plan against the live market data. What should I double-check?" },
  { label: "Market brief", intent: "market", prompt: "Give me a short market brief before I trade, using the CMC data and my plan." },
];
const REFRESH_MS = 180_000;

function lagosTime(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms));
}

export default function HertzAI({ plan, openSignal = 0 }: { plan: AiPlanContext; openSignal?: number }) {
  const [open, setOpen] = useState(false);
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const [cmc, setCmc] = useState<CmcState | null>(null);
  const [cmcLoading, setCmcLoading] = useState(false);
  const [messages, setMessages] = useState<UiMsg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (openSignal > 0) setOpen(true);
  }, [openSignal]);

  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const loadCmc = useCallback(async () => {
    setCmcLoading(true);
    try {
      const r = await fetch("/api/cmc/brief", { cache: "no-store" });
      const j = (await r.json()) as CmcState;
      setCmc(j);
    } catch {
      setCmc({ configured: true, available: false, message: "CMC data unavailable right now. Try again in a minute.", snapshot: null });
    } finally {
      setCmcLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/ai", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setAiOn(Boolean(j?.configured)); })
      .catch(() => { if (!cancelled) setAiOn(false); });
    loadCmc();
    const t = setInterval(loadCmc, REFRESH_MS);
    return () => { cancelled = true; clearInterval(t); };
  }, [open, loadCmc]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  useEffect(() => {
    if (open && aiOn) box.current?.focus();
  }, [open, aiOn]);

  const snap = cmc?.available ? cmc.snapshot : null;
  const brief = useMemo(() => buildBrief(snap, plan), [snap, plan]);

  const askAi = async (content: string) => {
    const history: UiMsg[] = [...messages, { role: "user", content }];
    setMessages(history);
    setInput("");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.map(({ role, content: c }) => ({ role, content: c })), plan }),
      });
      if (res.status === 503) {
        setAiOn(false);
        const j = await res.json().catch(() => null);
        setError(j?.error || "Hertz AI chat isn’t configured yet.");
        return;
      }
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || "Hertz AI couldn’t answer just now.");
      }
      const used = (res.headers.get("X-CMC-Used") || "none").split(",").filter(Boolean);
      const at = Number(res.headers.get("X-CMC-At") || 0);
      const meta = used[0] === "none" || !used.length
        ? "CMC data unavailable for this answer"
        : `Data used: ${used.map((u) => PART_LABEL[u as PartKey] ?? u).join(", ")}${at ? ` · ${lagosTime(at)} Lagos` : ""} · ${ATTRIBUTION}`;
      setMessages((prev) => [...prev, { role: "assistant", content: "", meta }]);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        const snapshot = acc;
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: snapshot };
          return next;
        });
      }
      if (!acc.trim()) setError("Hertz AI returned an empty reply. Try asking again.");
    } catch (e) {
      setError((e as Error).message || "Hertz AI couldn’t answer just now.");
    } finally {
      setBusy(false);
    }
  };

  const quick = (q: (typeof QUICK)[number]) => {
    if (busy) return;
    if (aiOn) { void askAi(q.prompt); return; }
    // No AI key: answer from the CMC numbers with fixed rules (or say CMC is unavailable).
    setError(null);
    setMessages((prev) => [
      ...prev,
      { role: "user", content: q.label },
      { role: "assistant", content: ruleAnswer(q.intent, snap, plan), tag: "rule-based" },
    ]);
  };

  const send = (text: string) => {
    const content = text.trim();
    if (!content || busy || !aiOn) return;
    void askAi(content);
  };

  const g = snap?.global;
  const fng = snap?.fng;

  return (
    <div className={`hertz-ai ${open ? "open" : ""}`}>
      {open && (
        <section className="ai-panel" role="dialog" aria-label="Hertz AI market agent">
          <header className="ai-head">
            <div>
              <div className="ai-name">Hertz AI <span className="ai-badge">market agent</span></div>
              <div className="ai-sub">Live CoinMarketCap data + your plan</div>
            </div>
            <button className="ai-close" onClick={() => setOpen(false)} aria-label="Close Hertz AI">✕</button>
          </header>

          <div className="ai-mkt" aria-label="Market data">
            {cmc === null || (cmcLoading && !cmc.snapshot && cmc.available === false && !cmc.message) ? (
              <div className="ai-mkt-note">Loading CMC data…</div>
            ) : !cmc.available ? (
              <div className="ai-mkt-off" role="status">
                <b>CMC data unavailable</b>
                <span>{cmc.configured ? (cmc.message ?? "Try again in a minute.") : "Add CMC_API_KEY on the server to turn on live market data."}</span>
                {cmc.configured && <button type="button" onClick={loadCmc} disabled={cmcLoading}>Retry</button>}
              </div>
            ) : (
              <>
                <div className="ai-chips">
                  {fng && <span className={`chip ${fng.value >= 80 || fng.value <= 20 ? "warn" : ""}`}>F&amp;G <b>{fng.value}</b> {fng.label}</span>}
                  {g?.marketCapChange24hPct != null && <span className="chip">Mkt 24h <b className={g.marketCapChange24hPct >= 0 ? "up" : "dn"}>{fPct(g.marketCapChange24hPct, 1)}</b></span>}
                  {g?.btcDominance != null && <span className="chip">BTC dom <b>{g.btcDominance.toFixed(1)}%</b></span>}
                  {["BTC", "ETH", "BNB"].map((k) => {
                    const c = snap!.quotes[k];
                    return c ? <span key={k} className="chip">{k} <b>{fUsd(c.price)}</b> <i className={(c.change24hPct ?? 0) >= 0 ? "up" : "dn"}>{fPct(c.change24hPct, 1)}</i></span> : null;
                  })}
                </div>
                {brief && <div className={`ai-brief lv-${brief.level}`}>{brief.headline}</div>}
                <details className="ai-used">
                  <summary>Data used{snap?.stale ? " (stale)" : ""} · {lagosTime(snap!.fetchedAt)} Lagos</summary>
                  <ul>
                    {PART_ENDPOINT_LIST.map(({ key, label, endpoint }) => (
                      <li key={key} className={snap!.ok[key] ? "ok" : "off"}>
                        {snap!.ok[key] ? "✓" : "✕"} {label} <code>{endpoint}</code>
                        {!snap!.ok[key] && snap!.errors[key] ? <em> — {snap!.errors[key]}</em> : null}
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            )}
            <div className="ai-attr">
              <a href="https://coinmarketcap.com/api/" target="_blank" rel="noopener noreferrer">{ATTRIBUTION} ↗</a>
              {cmc?.available && <button type="button" onClick={loadCmc} disabled={cmcLoading} aria-label="Refresh CMC data">{cmcLoading ? "…" : "Refresh"}</button>}
            </div>
          </div>

          <div className="ai-quick" role="group" aria-label="Quick questions">
            {QUICK.map((q) => (
              <button key={q.label} type="button" onClick={() => quick(q)} disabled={busy}>{q.label}</button>
            ))}
          </div>

          <div className="ai-log" ref={scroller}>
            {messages.length === 0 && (
              <div className="ai-empty">
                <p>Hi, I’m Hertz AI. Tap a button above, or {aiOn ? "ask me anything about your plan or the market." : "ask me once the chat AI is switched on."}</p>
                {aiOn === false && <p><b>Chat AI is off.</b> The buttons still work using fixed rules on the CMC numbers. To turn chat on, the site owner adds <code>OPENAI_API_KEY</code> (a free Groq key works) in Vercel and redeploys.</p>}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`ai-msg ${m.role}`}>
                <span>{m.role === "user" ? "You" : `Hertz AI${m.tag ? ` · ${m.tag}` : ""}`}</span>
                <p>{m.content || (busy && i === messages.length - 1 ? "…" : "")}</p>
                {m.meta && <small className="ai-meta">{m.meta}</small>}
              </div>
            ))}
            {error && <div className="ai-err">{error}</div>}
          </div>
          <form className="ai-form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <textarea
              ref={box}
              rows={2}
              value={input}
              disabled={busy || !aiOn}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={aiOn === null ? "Checking Hertz AI…" : aiOn ? "Ask about this plan or the market…" : "Chat needs an AI key. Buttons above still work."}
              aria-label="Message Hertz AI"
            />
            <button type="submit" disabled={busy || !aiOn || !input.trim()}>Send</button>
          </form>
          <div className="ai-foot">{ATTRIBUTION} · {DISCLAIMER}</div>
        </section>
      )}
      <button className="ai-fab" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={undefined}>
        {open ? "Close" : "Hertz AI"}
      </button>
    </div>
  );
}
