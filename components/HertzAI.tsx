"use client";
import { useEffect, useRef, useState } from "react";
import type { AiPlanContext, ChatMessage } from "@/lib/ai";

const SUGGESTIONS = [
  "Is Hyper Lev better for this plan?",
  "Explain my risk and reward",
  "What does the 95x cap mean?",
];

export default function HertzAI({ plan, openSignal = 0 }: { plan: AiPlanContext; openSignal?: number }) {
  const [open, setOpen] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (openSignal > 0) setOpen(true);
  }, [openSignal]);

  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/ai", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setConfigured(Boolean(j?.configured)); })
      .catch(() => { if (!cancelled) setConfigured(false); });
    return () => { cancelled = true; };
  }, [open]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  useEffect(() => {
    if (open) box.current?.focus();
  }, [open, configured]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    if (configured === false) return;
    const history: ChatMessage[] = [...messages, { role: "user", content }];
    setMessages(history);
    setInput("");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, plan }),
      });
      if (res.status === 503) {
        setConfigured(false);
        const j = await res.json().catch(() => null);
        setError(j?.error || "Hertz AI isn’t configured yet.");
        setBusy(false);
        return;
      }
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error || "Hertz AI couldn’t answer just now.");
      }
      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);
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
          if (last?.role === "assistant") next[next.length - 1] = { role: "assistant", content: snapshot };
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

  return (
    <div className={`hertz-ai ${open ? "open" : ""}`}>
      {open && (
        <section className="ai-panel" role="dialog" aria-label="Hertz AI">
          <header className="ai-head">
            <div>
              <div className="ai-name">Hertz AI</div>
              <div className="ai-sub">Asks about your plan, HertzFlow, or risk</div>
            </div>
            <button className="ai-close" onClick={() => setOpen(false)} aria-label="Close Hertz AI">✕</button>
          </header>

          {configured === false ? (
            <div className="ai-empty">
              <p><b>Hertz AI isn’t configured yet.</b></p>
              <p>That’s okay — the rest of FlowPlan still works. To turn the chat on, the site owner adds an OpenAI API key in Vercel (Environment Variables → <code>OPENAI_API_KEY</code>) and redeploys. No key is stored in the app code.</p>
            </div>
          ) : (
            <>
              <div className="ai-log" ref={scroller}>
                {messages.length === 0 && (
                  <div className="ai-empty">
                    <p>Hi — I’m Hertz AI. Ask anything about this plan, Hyper Lev vs Normal, leverage, or risk. This is not financial advice.</p>
                    <div className="ai-suggest">
                      {SUGGESTIONS.map((s) => (
                        <button key={s} type="button" onClick={() => send(s)} disabled={busy}>{s}</button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`ai-msg ${m.role}`}>
                    <span>{m.role === "user" ? "You" : "Hertz AI"}</span>
                    <p>{m.content || (busy && i === messages.length - 1 ? "…" : "")}</p>
                  </div>
                ))}
                {error && <div className="ai-err">{error}</div>}
              </div>
              <form className="ai-form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
                <textarea
                  ref={box}
                  rows={2}
                  value={input}
                  disabled={busy}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send(input);
                    }
                  }}
                  placeholder={configured === null ? "Checking Hertz AI…" : "Ask about this plan…"}
                  aria-label="Message Hertz AI"
                />
                <button type="submit" disabled={busy || !input.trim()}>Send</button>
              </form>
            </>
          )}
        </section>
      )}
      <button className="ai-fab" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={undefined}>
        {open ? "Close" : "Hertz AI"}
      </button>
    </div>
  );
}
