"use client";
import { useEffect, useState } from "react";

/** Text-based numeric input that lets users type freely ("-", "0.", "") and reports parsed numbers. */
export default function NumInput({
  value, onChange, allowEmpty = false, ariaLabel, placeholder, inputMode = "decimal", id,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  allowEmpty?: boolean;
  ariaLabel: string;
  placeholder?: string;
  inputMode?: "decimal" | "numeric";
  id?: string;
}) {
  const [str, setStr] = useState(value == null ? "" : String(value));
  useEffect(() => {
    const parsed = str.trim() === "" ? null : Number(str.replace(",", "."));
    if (parsed !== value && !(parsed != null && value != null && Math.abs(parsed - value) < 1e-12)) {
      setStr(value == null ? "" : String(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      id={id}
      aria-label={ariaLabel}
      inputMode={inputMode}
      placeholder={placeholder}
      value={str}
      onChange={(e) => {
        const s = e.target.value.replace(/[^\d.,\-+]/g, "");
        setStr(s);
        if (s.trim() === "") {
          if (allowEmpty) onChange(null);
          return;
        }
        const n = Number(s.replace(",", "."));
        if (isFinite(n)) onChange(n);
      }}
    />
  );
}
