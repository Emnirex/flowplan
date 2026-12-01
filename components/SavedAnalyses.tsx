"use client";
import { useEffect, useState } from "react";
import { fmtLev, fmtPrice } from "@/lib/calc";
import {
  addAnalysis, buildAnalysis, defaultAnalysisTitle, fmtAnalysisTime, loadAnalyses, persistAnalyses,
  removeAnalysis, type AnalysisLevels, type ChartAnalysis,
} from "@/lib/analysis";
import type { ShareablePlan } from "@/lib/plan";

export default function SavedAnalyses({
  symbol, interval, plan, levels, onOpen,
}: {
  symbol: string;
  interval: string;
  plan: ShareablePlan;
  levels: AnalysisLevels;
  onOpen: (analysis: ChartAnalysis) => void;
}) {
  const [items, setItems] = useState<ChartAnalysis[]>([]);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [snapshot, setSnapshot] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setItems(loadAnalyses());
  }, []);

  const flash = (t: string) => {
    setMsg(t);
    setErr(null);
    window.setTimeout(() => setMsg((m) => (m === t ? null : m)), 2500);
  };

  const save = () => {
    const res = buildAnalysis({
      title,
      notes,
      snapshotUrl: snapshot,
      symbol,
      interval,
      plan,
      levels,
    });
    if (!res.ok) {
      setMsg(null);
      setErr(
        res.error === "snapshot"
          ? "That doesn’t look like a TradingView link. Paste a link from tradingview.com, or leave it blank."
          : "Couldn’t save this analysis. Check the market and timeframe.",
      );
      return;
    }
    const list = addAnalysis(items, res.analysis);
    persistAnalyses(list);
    setItems(list);
    setTitle("");
    setNotes("");
    setSnapshot("");
    flash("Saved to this browser.");
  };

  const remove = (id: string) => {
    const list = removeAnalysis(items, id);
    persistAnalyses(list);
    setItems(list);
  };

  const placeholder = defaultAnalysisTitle(symbol, interval, plan.inputs.side);

  return (
    <section className="panel analyses-panel" aria-label="Saved analyses">
      <div className="kicker">Saved analyses <span>kept on this device</span></div>
      <p className="note">
        Save this market, timeframe and plan so you can open it again later. On the Pro chart, tap the camera icon (top right) to save a picture of your drawings, then paste the TradingView link here if you want.
      </p>
      <div className="analysis-form">
        <label>
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={placeholder}
            aria-label="Analysis title"
          />
        </label>
        <label>
          Notes / bias
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Bullish if price holds entry"
            aria-label="Notes or bias"
          />
        </label>
        <label>
          TradingView snapshot link (optional)
          <input
            value={snapshot}
            onChange={(e) => setSnapshot(e.target.value)}
            placeholder="https://www.tradingview.com/x/…"
            aria-label="TradingView snapshot link"
          />
        </label>
        <button type="button" className="small-btn accent" onClick={save}>Save this analysis</button>
      </div>
      {msg && <div className="pxs">{msg}</div>}
      {err && <div className="pxs bad">{err}</div>}
      {items.length === 0 ? (
        <p className="note">No saved analyses yet.</p>
      ) : (
        <ul className="journal-list analysis-list">
          {items.map((a) => (
            <li key={a.id}>
              <button type="button" className="journal-item" onClick={() => onOpen(a)}>
                <b>{a.title}</b>
                <span>
                  {a.symbol} · {a.interval} · {a.side} {fmtLev(a.leverage)}
                  {a.levels.entry != null ? ` · entry ${fmtPrice(a.levels.entry)}` : ""}
                </span>
                {a.notes ? <span className="analysis-notes">{a.notes}</span> : null}
                <em>{fmtAnalysisTime(a.savedAt)}</em>
              </button>
              <div className="analysis-row-actions">
                {a.snapshotUrl && (
                  <a className="small-btn" href={a.snapshotUrl} target="_blank" rel="noopener noreferrer">
                    Snapshot ↗
                  </a>
                )}
                <button type="button" className="small-btn danger" onClick={() => remove(a.id)} aria-label={`Delete ${a.title}`}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
