"use client";
import { useMemo, useState } from "react";
import { fmtNum, fmtPrice, fmtSigned, type PayoffPoint } from "@/lib/calc";

export default function PayoffChart({
  points, entry, sl, tp, liq, target, side,
}: {
  points: PayoffPoint[];
  entry: number | null;
  sl: number | null;
  tp: number | null;
  liq: number | null;
  target: number | null;
  side: "long" | "short";
}) {
  const [hover, setHover] = useState<number | null>(null);
  const geom = useMemo(() => {
    if (points.length < 2) return null;
    const W = 800, H = 260, padL = 54, padR = 16, padT = 18, padB = 32;
    const xs = points.map((p) => p.price);
    const ys = points.flatMap((p) => [p.normal, p.hyper]);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    let minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
    if (minY === maxY) { minY -= 1; maxY += 1; }
    const yPad = (maxY - minY) * 0.12;
    minY -= yPad; maxY += yPad;
    const x = (px: number) => padL + ((px - minX) / (maxX - minX || 1)) * (W - padL - padR);
    const y = (v: number) => padT + ((maxY - v) / (maxY - minY || 1)) * (H - padT - padB);
    const path = (key: "normal" | "hyper") =>
      points.map((p, i) => `${i ? "L" : "M"}${x(p.price).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
    const ticks = [minX, (minX + maxX) / 2, maxX];
    const zero = y(0);
    return { W, H, padL, padR, padT, padB, x, y, path, ticks, zero, minX, maxX, minY, maxY };
  }, [points]);

  if (!geom) {
    return (
      <section className="panel payoff-panel" aria-label="PnL payoff chart">
        <div className="kicker">PnL across prices</div>
        <p className="note">Waiting for an oracle price so the payoff curve can be drawn.</p>
      </section>
    );
  }

  const marks: { price: number; label: string; color: string }[] = [];
  if (entry) marks.push({ price: entry, label: "Entry", color: "#22d3ee" });
  if (target) marks.push({ price: target, label: "Target", color: "#67e8f9" });
  if (tp) marks.push({ price: tp, label: "TP", color: "#3dd68c" });
  if (sl) marks.push({ price: sl, label: "SL", color: "#f07167" });
  if (liq) marks.push({ price: liq, label: "Liq", color: "#f5c76b" });

  const i = hover != null ? Math.max(0, Math.min(points.length - 1, hover)) : null;
  const tip = i != null ? points[i] : null;

  return (
    <section className="panel payoff-panel" aria-label="PnL payoff chart">
      <div className="chart-toolbar">
        <div>
          <div className="kicker">PnL across prices <span>{side}</span></div>
          <div className="chart-sub">Net USDT in each mode if price goes here (TP, SL and liquidation still apply).</div>
        </div>
        <div className="chart-legend">
          <span><i style={{ background: "#9aa8ad" }} /> Normal</span>
          <span><i style={{ background: "#22d3ee" }} /> Hyper Lev</span>
        </div>
      </div>
      <div className="payoff-wrap">
        <svg viewBox={`0 0 ${geom.W} ${geom.H}`} role="img" aria-label="Payoff chart"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const svg = e.currentTarget;
            const rect = svg.getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * geom.W;
            const price = geom.minX + ((px - geom.padL) / (geom.W - geom.padL - geom.padR)) * (geom.maxX - geom.minX);
            let best = 0, bestD = Infinity;
            points.forEach((p, idx) => {
              const d = Math.abs(p.price - price);
              if (d < bestD) { bestD = d; best = idx; }
            });
            setHover(best);
          }}>
          <line x1={geom.padL} x2={geom.W - geom.padR} y1={geom.zero} y2={geom.zero} stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
          {marks.map((m) => (
            <g key={m.label}>
              <line x1={geom.x(m.price)} x2={geom.x(m.price)} y1={geom.padT} y2={geom.H - geom.padB} stroke={m.color} strokeOpacity="0.55" strokeDasharray="4 3" />
              <text x={geom.x(m.price) + 3} y={geom.padT + 11} fill={m.color} fontSize="10" fontFamily="IBM Plex Mono, monospace">{m.label}</text>
            </g>
          ))}
          <path d={geom.path("normal")} fill="none" stroke="#9aa8ad" strokeWidth="2" />
          <path d={geom.path("hyper")} fill="none" stroke="#22d3ee" strokeWidth="2.2" />
          {tip && (
            <g>
              <line x1={geom.x(tip.price)} x2={geom.x(tip.price)} y1={geom.padT} y2={geom.H - geom.padB} stroke="rgba(234,246,248,0.35)" />
              <circle cx={geom.x(tip.price)} cy={geom.y(tip.normal)} r="3.5" fill="#9aa8ad" />
              <circle cx={geom.x(tip.price)} cy={geom.y(tip.hyper)} r="3.5" fill="#22d3ee" />
            </g>
          )}
          {geom.ticks.map((t) => (
            <text key={t} x={geom.x(t)} y={geom.H - 10} textAnchor="middle" fill="#6b7d82" fontSize="10" fontFamily="IBM Plex Mono, monospace">{fmtPrice(t)}</text>
          ))}
          <text x={4} y={geom.y(geom.maxY) + 8} fill="#6b7d82" fontSize="10" fontFamily="IBM Plex Mono, monospace">{fmtSigned(geom.maxY, 0)}</text>
          <text x={4} y={geom.zero + 3} fill="#6b7d82" fontSize="10" fontFamily="IBM Plex Mono, monospace">0</text>
          <text x={4} y={geom.y(geom.minY)} fill="#6b7d82" fontSize="10" fontFamily="IBM Plex Mono, monospace">{fmtSigned(geom.minY, 0)}</text>
        </svg>
        {tip && (
          <div className="payoff-tip">
            <b>{fmtPrice(tip.price)}</b>
            <span>Normal {fmtSigned(tip.normal)} USDT</span>
            <span>Hyper {fmtSigned(tip.hyper)} USDT</span>
            <span>{fmtNum(tip.movePct, 3)}% move</span>
          </div>
        )}
      </div>
    </section>
  );
}
