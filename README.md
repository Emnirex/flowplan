# FlowPlan — a community tool for HertzFlow

**by @emnirex · Hertzflow Africa**

FlowPlan is a free trade planner for [HertzFlow](https://www.hertzflow.xyz/) (RFQ perps on BNB Chain, USDT collateral).
Before you open a trade, it shows you whether **Normal** mode or **Hyper Lev** mode leaves you more money, and checks the Hyper Lev rules for you.

> ⚠️ **Estimates only, not financial advice, check the official app.**
> FlowPlan is an **unofficial** community tool. It is not made by, affiliated with, or endorsed by HertzFlow.
> It never places trades and never asks your wallet to sign anything.

---

## What it does

- **Trade-page layout** inspired by the HertzFlow trade screen (slim nav, ticker, market header, chart + plan ticket, bottom tabs), but FlowPlan is still an unofficial community tool. On a laptop the chart is capped (about 45–55vh, max 520px) so the ticket, bottom tabs and a compact Plan results summary (PnL at TP/SL for Normal and Hyper Lev, liquidation price, R:R) stay on screen; use Full screen for a larger chart. Wide screens (about 1500px and up) add a third column with that summary. It does not use HertzFlow’s logo and never places trades. The primary button is **Save plan**; **Open on HertzFlow** jumps to the official pair page.
- **Live prices** for the 4 markets HertzFlow currently trades (BTC/USD, ETH/USD, BNB/USD, XAU/USD), filtered from the Oracle feed, refreshed every 15 seconds, with the oracle time shown in Africa/Lagos time. A **live ticker** under the header shows each price and its 24h change. The market header also shows reference **24h high / low / volume** from Binance (or COMEX gold). Liquidity and open interest are not invented here — use the official app. Add a pair in `lib/markets.ts` when HertzFlow lists a new one.
- **Searchable market picker** grouped as Crypto and Commodities, Long/Short, collateral, a leverage slider (1.1x to 95x), and an expected move as a % or as a target price.
- **Right-hand plan ticket** — Long / Short, Normal vs Hyper Lev, collateral, leverage slider (1.1x–95x) with a value pill, expected move, TP/SL, an Order details summary (fees, liq price, slippage not modelled, leverage, entry, PnL at TP/SL, R:R), then Save plan.
- **Bottom tabs** under the chart: Plan results (PnL charts and numbers), Saved plans, Saved analyses, Alerts / history, and How it works (settings, math, glossary). Hertz AI stays a floating button.
- **Pro chart (TradingView)** — the free Advanced Real-Time Chart widget in the chart section, with the left drawing toolbar, indicators, timeframes, symbol search and a **Full screen** button (plus an Exit button, and Esc to leave). It follows the market you pick in the planner (Binance BTC/ETH/BNB, OANDA gold). TradingView's own alerts and replay need a TradingView account. Chart data comes from TradingView, not the HertzFlow oracle. Switch to **My plan levels** to see FlowPlan's own chart with Entry, Target, Take profit, Stop loss and Liquidation lines (crypto candles from Binance, gold from COMEX / PAXG). Your plan levels also appear as a small legend above the TradingView chart. Use the camera icon on the TradingView chart to save a picture of your drawings (this is TradingView’s own save-image button). **Saved analyses** (in the bottom tab) stores the market, timeframe, title, notes/bias, an optional pasted TradingView snapshot link, and your plan levels on this device. Tap one to reopen it.
- **PnL across prices** chart, so you can see how Normal and Hyper Lev would net if price moves.
- **Risk / reward** ratio, and a **size-from-risk** calculator (set how many USDT you can lose if the stop hits, and FlowPlan fills in the collateral).
- **Saved plans** on this device (they stay in your browser) and a **share link** or text summary of the current setup.
- **Market alerts** — set a price (above or below), get a ping when a market makes a big move (5 minutes or 1 hour, with a cooldown), or when price gets close to your plan's take profit, stop loss or liquidation. Alerts are saved on this device. You can turn on browser pop-ups (they work while the FlowPlan tab is open, even in the background) plus an in-app banner and optional sound. Phones and Pi Browser may only show the banner. Closing the tab stops the pings; this is not a push-notification service.
- **Hertz AI** — an optional chat assistant in the corner. It can answer questions about your current plan, HertzFlow, leverage, Hyper Lev and risk. It needs an `OPENAI_API_KEY` in Vercel (or a compatible provider). If the key is missing, the chat shows a friendly “isn’t configured yet” message. This is not financial advice.
- **Hold time and a funding/borrow rate** (%/hour, editable) for the holding cost.
- **Stop loss and take profit** as PnL % of collateral.
- **Side-by-side results** for each mode: position size, fees or profit share (with the tier shown), funding, gross PnL, net PnL and ROI on collateral.
- **Verdict banner** that says which mode nets more and why, with an **"Open this trade on HertzFlow"** button.
- **Hyper Lev rule checks**: minimum size, the mandatory −80% to −30% SL band, the leverage range and market-only orders.
- **"If your stop loss is hit"**: what you would lose in each mode.
- **Rough liquidation distance** (≈ 1 / leverage, approximate).
- **"How the numbers work"**: every step of the math, the full profit-share tier table with your tier highlighted, and a glossary that links to the official docs.
- **Settings**: Normal fee in bps (default 5, docs say 4–6), Hyper min size (default 750, docs example), leverage ranges, and an optional loss rebate.
- **Read-only Connect Wallet** (Rabby, MetaMask or any browser wallet). It asks to switch to BNB Smart Chain, shows your USDT (BSC) and BNB balance, and has a **Use balance** button. It warns you if your collateral is more than your balance. No transactions and no signatures.

Nothing to configure: **no API keys, no `.env` file, no environment variables.**

---

## Run it on Windows (step by step)

### 1. Install the tools (one time)
1. Install **Node.js LTS** (version 20 or newer) from https://nodejs.org. Click "Next" through the installer and keep the defaults.
2. Install **VS Code** from https://code.visualstudio.com.
3. (Optional) Install **Git** from https://git-scm.com if you want to push to GitHub.

### 2. Open the project
1. Unzip `flowplan.zip` somewhere easy, for example `C:\Users\<you>\Documents\flowplan`.
2. Open VS Code, then go to **File → Open Folder…** and pick the `flowplan` folder.
3. Open a terminal inside VS Code: **Terminal → New Terminal**.

### 3. Install and start
Type these in the terminal and press Enter after each one:

```bash
npm install
npm run dev
```

Then open **http://localhost:3000** in your browser. 🎉

To stop the app, click in the terminal and press `Ctrl + C`.

### Other commands
| Command | What it does |
| --- | --- |
| `npm test` | Runs the math unit tests (vitest) |
| `npm run build` | Makes a production build (same check Vercel runs) |
| `npm start` | Serves the production build after `npm run build` |

**Tip:** If PowerShell says *"running scripts is disabled on this system"*, use **Command Prompt** instead. In VS Code, click the `˅` next to the `+` in the terminal panel, choose **Command Prompt**, and run the commands again.

---

## Put it online for free with Vercel

1. Create a new **empty** repository on GitHub, for example `flowplan`.
2. Upload the project to it. Either drag the files into GitHub's **"uploading an existing file"** page (don't upload `node_modules` or `.next`), or run:
   ```bash
   git init
   git add .
   git commit -m "FlowPlan"
   git branch -M main
   git remote add origin https://github.com/<your-username>/flowplan.git
   git push -u origin main
   ```
3. Go to https://vercel.com, sign in with GitHub, then click **Add New… → Project**.
4. Pick your `flowplan` repository and click **Import**.
5. Leave everything as it is. The framework is detected as **Next.js**, and you **don't need any environment variables**.
6. Click **Deploy**. In about a minute you'll get a link like `https://flowplan-xyz.vercel.app`.

Every time you push to GitHub after that, Vercel updates the site automatically.

### Optional: turn on Hertz AI

Hertz AI needs an API key. Do **not** put the key in the code or in GitHub.

1. Create an account at https://platform.openai.com and add a payment method if OpenAI asks for one.
2. Open https://platform.openai.com/api-keys, click **Create new secret key**, copy the key, and store it somewhere safe. You will not see it again.
3. In Vercel, open your `flowplan` project → **Settings** → **Environment Variables**.
4. Add a variable named exactly `OPENAI_API_KEY` and paste the key as the value. Leave it available for Production (and Preview if you like).
5. Optional: `OPENAI_MODEL` (default `gpt-4o-mini`) and `OPENAI_BASE_URL` (default `https://api.openai.com/v1`) if you use a compatible provider.
6. Redeploy the project (Deployments → ⋯ on the latest deploy → Redeploy, or push a new commit). After it finishes, open FlowPlan and click **Hertz AI**.

If the key is missing, the chat button still appears, but the panel will say Hertz AI isn’t configured yet. The rest of the app works without it.


---

## How the math works (short version)

All math lives in [`lib/calc.ts`](lib/calc.ts) and is unit-tested in [`tests/calc.test.ts`](tests/calc.test.ts).

- **Size** = collateral × leverage
- **Gross PnL** = size × price move % (capped at your TP or SL if the move reaches them)
- **Funding** = size × rate %/h × hours (negative means you pay; it applies in both modes)
- **Normal net** = gross − open fee − close fee + funding (+ loss rebate if turned on)
  - Fees are 4–6 bps of size each way (adjustable, default 5).
  - The loss rebate is collateral × factor (up to 20%). It only applies on a losing close and never takes you past break-even.
- **Hyper Lev net** = gross − profit share + funding
  - Open and close fees are 0%.
  - The profit share is only taken on a profit, on gross directional PnL, using ROI = gross / collateral:

| ROI % at close | You keep |
| --- | --- |
| 0% – 1% | 20% |
| 1% – 5% | 20% → 50% (linear) |
| 5% – 100% | 50% → 80% (linear) |
| 100% – 500% | 80% |
| 500% – 2,500% | 80% → 90% (linear) |
| > 2,500% | 90% |

  - **No profit share on losses.** If the trade loses, you only lose the loss plus funding.
- **Liquidation distance** ≈ 1 / leverage (approximate). The liquidation fee is 20 bps of size.

**Mockup example** (100 USDT, 10x, +0.09%, 1h, −0.004%/h, 5 bps):
Normal = 0.90 − 1.00 − 0.04 = **−0.14 USDT**.
Hyper Lev = 0.90 × 20% − 0.04 = **+0.14 USDT**.

Sources: [Hyper Lev docs](https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/hyper-lev) · [Position Management docs](https://hertzflow.gitbook.io/hertzflow-docs/trade-on-hertzflow/position-management) · [Oracle API](https://hertzflow.gitbook.io/hertzflow-docs/tech-docs/api)

### What isn't modelled
- Price impact (it settles at close and can be positive or negative)
- Slippage
- Maintenance margin in the liquidation price
- Gas and execution fees

The live HertzFlow trade panel shows a **95x** max on the current markets, so the slider and the default Hyper Lev max are capped at 95x (docs still mention an example Hyper band of 85x–200x). Defaults: Normal 1.1x–50x (docs example for majors), Hyper Lev 85x–95x. The Hyper minimum size (750 USDT) is also a docs example. Each market can differ, so check the app and edit the ranges in Settings.

---

## Project files

```
app/
  api/prices/route.ts   Server route: HertzFlow Oracle + 5m/1h/24h reference changes (10s cache)
  api/candles/route.ts  Server route: reference candles (Binance / gold)
  api/ai/route.ts      Hertz AI chat (needs OPENAI_API_KEY; never commit keys)
  layout.tsx            Page title, social preview metadata
  page.tsx              Home page
  globals.css           Styles (dark + cyan theme)
  icon.png, apple-icon.png, opengraph-image.png, twitter-image.png
components/
  Planner.tsx           The planner UI
  MarketTicker.tsx      Live price strip (price + 24h change)
  AlertsPanel.tsx       Alerts drawer, permission button, history, toasts
  useMarketAlerts.ts    Alert engine hook (localStorage + Notification API)
  ChartSection.tsx      Chart tabs (TradingView / plan levels) + full screen
  TradingViewChart.tsx  TradingView Advanced Chart widget (no API key)
  SavedAnalyses.tsx     Saved chart analyses (localStorage)
  PriceChart.tsx        Plan-levels candlestick chart (lightweight-charts)
  PayoffChart.tsx       PnL across prices
  PlanJournal.tsx       Saved plans + share link
  HertzAI.tsx           In-app chat assistant
  useWallet.ts          Read-only wallet hook (connect, switch to BSC, balances)
  NumInput.tsx, Tip.tsx Small UI helpers
lib/
  calc.ts               All the trading math (pure functions)
  markets.ts            The 4 traded pairs + TradingView symbol map
  plan.ts               Share-link encode/decode and journal storage
  analysis.ts           Saved chart-analysis rules and storage (pure functions)
  alerts.ts             Alert-trigger rules and storage (pure functions)
  refQuotes.ts          5m / 1h / 24h reference percent changes
  ai.ts                 Hertz AI prompt and input sanitizers
  wallet.ts             BSC chain + USDT balance helpers (viem)
tests/                  Unit tests (math + alert triggers)
public/                 Logo + fonts
```

USDT on BNB Smart Chain: `0x55d398326f99059fF775485246999027B3197955` (18 decimals, read from the token contract).

Made with 💙 for the HertzFlow community.
