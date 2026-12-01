"use client";
import { marketAvatar, marketBase } from "@/lib/markets";

export default function MarketIcon({ symbol, size = 28 }: { symbol: string; size?: number }) {
  const { bg, fg } = marketAvatar(symbol);
  const label = marketBase(symbol).slice(0, 3);
  return (
    <span
      className="mkt-icon"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.max(9, size * 0.34) }}
      aria-hidden="true"
    >
      {label}
    </span>
  );
}
