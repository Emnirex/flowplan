"use client";
import { useEffect, useRef, useState } from "react";
import { tradingViewHref, tradingViewSymbol } from "@/lib/markets";

const SCRIPT = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";

export default function TradingViewChart({ symbol, expanded = false }: { symbol: string; expanded?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const tv = tradingViewSymbol(symbol);

  useEffect(() => {
    const box = host.current;
    if (!box) return;
    let cancelled = false;
    let poll = 0;
    setLoaded(false);

    const start = () => {
      if (cancelled) return;
      const width = Math.max(box.clientWidth, 160);
      const height = Math.max(box.clientHeight, 200);
      const narrow = width < 520;
      box.innerHTML = "";

      const widget = document.createElement("div");
      widget.className = "tradingview-widget-container__widget";
      widget.style.width = "100%";
      widget.style.height = "calc(100% - 28px)";
      box.appendChild(widget);

      const copy = document.createElement("div");
      copy.className = "tradingview-widget-copyright";
      const link = document.createElement("a");
      const hostName = typeof window !== "undefined" ? window.location.hostname : "flowplan";
      link.href = `${tradingViewHref(symbol)}?utm_source=${encodeURIComponent(hostName)}&utm_medium=widget_new&utm_campaign=advanced-chart`;
      link.rel = "noopener nofollow";
      link.target = "_blank";
      link.textContent = `${tv.replace(":", " ")} chart`;
      copy.appendChild(link);
      copy.appendChild(document.createTextNode(" by TradingView"));
      box.appendChild(copy);

      const script = document.createElement("script");
      script.src = SCRIPT;
      script.type = "text/javascript";
      script.async = true;
      script.text = JSON.stringify({
        width,
        height: Math.max(120, height - 28),
        autosize: false,
        symbol: tv,
        interval: "60",
        timezone: "Africa/Lagos",
        theme: "dark",
        style: "1",
        locale: "en",
        backgroundColor: "#0c1217",
        gridColor: "rgba(34, 211, 238, 0.08)",
        hide_top_toolbar: false,
        hide_side_toolbar: narrow,
        hide_legend: false,
        allow_symbol_change: true,
        save_image: true,
        withdateranges: true,
        calendar: false,
        hide_volume: false,
        support_host: "https://www.tradingview.com",
      });
      box.appendChild(script);

      poll = window.setInterval(() => {
        if (cancelled) return;
        if (box.querySelector("iframe")) {
          setLoaded(true);
          window.clearInterval(poll);
        }
      }, 200);
    };

    // Wait two frames so fullscreen CSS has been applied before measuring.
    const id = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(start);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(id);
      if (poll) window.clearInterval(poll);
      box.innerHTML = "";
    };
  }, [tv, symbol, expanded]);

  return (
    <div className="tv-stage">
      <div className="tradingview-widget-container" ref={host} style={{ width: "100%", height: "100%" }} />
      {!loaded && <div className="chart-msg">Loading TradingView chart…</div>}
    </div>
  );
}
