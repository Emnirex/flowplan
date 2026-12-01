import type { Check } from "@/lib/calc";

export default function Tick({ level }: { level: Check["level"] }) {
  const sym = level === "ok" ? "✓" : level === "fail" ? "✕" : level === "warn" ? "!" : "i";
  return <div className={`tick ${level}`} aria-hidden="true">{sym}</div>;
}
