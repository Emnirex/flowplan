"use client";
import { useEffect, useRef, useState } from "react";

/** Small "i" info bubble. Opens on hover/focus/tap; optional link to the official docs. */
export default function Tip({ text, href, label = "More info" }: { text: string; href?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <span className="tip" ref={ref} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}>
        i
      </button>
      {open && (
        <span className="bubble" role="tooltip">
          {text}
          {href && (
            <>
              <br />
              <a className="doclink" href={href} target="_blank" rel="noopener noreferrer" onMouseDown={(e) => e.preventDefault()}>
                Official docs ↗
              </a>
            </>
          )}
        </span>
      )}
    </span>
  );
}
