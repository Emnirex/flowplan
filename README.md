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
- **Hertz AI market agent (v1.5.0)** — the floating Hertz AI drawer now pulls **live CoinMarketCap data on the server** (Fear & Greed, global market cap and BTC dominance, BTC/ETH/BNB quotes, top gainers/losers, trending) and combines it with your current plan (pair, side, leverage, TP/SL, liquidation, R:R). Tap **What's moving?**, **Review my plan** or **Market brief**, or ask your own question. The drawer shows exactly which CMC data was used, says "Data from CoinMarketCap", and adds a not-financial-advice line. With no AI key the three buttons still work from fixed rules on the CMC numbers; with no CMC key the drawer says "CMC data unavailable" and never shows made-up numbers. See [Hackathon](#hackathon-build-with-cmc-api-hackathon).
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

The planner itself needs nothing: **no API keys and no `.env` file** for prices, charts, plans and alerts. Two optional server keys switch on the Hertz AI market agent: `CMC_API_KEY` (live market data) and `OPENAI_API_KEY` (chat AI, a free Groq key works). See [Hackathon](#hackathon-build-with-cmc-api-hackathon).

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

### Optional: turn on the Hertz AI market agent

Do **not** put any key in the code or in GitHub. Keys live only in Vercel (or a local `.env.local` file that git ignores). Both are optional and independent:

| Variable | What it turns on | Default |
| --- | --- | --- |
| `CMC_API_KEY` | Live CoinMarketCap data in the Hertz AI drawer | none: drawer says "CMC data unavailable" |
| `OPENAI_API_KEY` | The chat box (works with any OpenAI-compatible provider) | none: quick buttons use rule-based answers |
| `OPENAI_BASE_URL` | Which provider to call | `https://api.groq.com/openai/v1` (free Groq) |
| `OPENAI_MODEL` | Which model to use | `openai/gpt-oss-120b` |

See the [Hackathon](#hackathon-build-with-cmc-api-hackathon) section for the step-by-step key setup. After you add or change a variable in Vercel, **redeploy** so it takes effect.

---

## Hackathon: Build with CMC API Hackathon

FlowPlan v1.5.0 is an entry in the [Build with CMC: API Hackathon, Round 2](https://coinmarketcap.com/api/resources/api-hackathon-2026-11/) (track: **AI Agents and Automation**). FlowPlan already existed; **the new, clearly identified CMC integration is the Hertz AI market agent** (`lib/cmc.ts`, `lib/brief.ts`, `app/api/cmc/brief/route.ts`, the upgraded `app/api/ai/route.ts` and `components/HertzAI.tsx`).

**Data from CoinMarketCap.** FlowPlan is an unofficial community tool and is not affiliated with CoinMarketCap or HertzFlow. Nothing here is financial advice.

### What the agent does
1. The browser opens the Hertz AI drawer and calls `GET /api/cmc/brief` (our own route).
2. The server reads `CMC_API_KEY`, calls CoinMarketCap, and keeps the result in a shared **3-minute cache** (one refresh costs about 6 API credits, however many people look).
3. The drawer shows the numbers and a **"Data used"** list of the endpoints that loaded, plus a rule-based "brief before you trade" for your current plan.
4. When you ask the chat AI, `POST /api/ai` fetches the same cached CMC data **on the server**, puts it and your plan in the prompt, and tells the model to use only those numbers. The reply is labelled with the data it used.
5. The API key is never sent to the browser and never returned in any response.

### CMC endpoints used (all server-side, header `X-CMC_PRO_API_KEY`)
| Purpose | Endpoint | Plan needed |
| --- | --- | --- |
| Fear & Greed | `GET /v3/fear-and-greed/latest` | Basic and up |
| Total market cap, BTC dominance | `GET /v1/global-metrics/quotes/latest` | Basic and up |
| BTC / ETH / BNB price and % changes | `GET /v3/cryptocurrency/quotes/latest?id=1,1027,1839` | Basic and up |
| Top gainers and losers (24h) | `GET /v1/cryptocurrency/trending/gainers-losers` (called twice, desc and asc) | **Startup** and up |
| Trending by CMC search volume | `GET /v1/cryptocurrency/trending/latest` | **Startup** and up |

If an endpoint is not in your plan (for example gainers/losers on the free Basic plan) that part is marked unavailable in the "Data used" list and the rest still works. XAU/USD (gold) has no CMC crypto quote, so gold plans only get market-wide context.

### Rules the agent applies (no AI needed)
Sentiment extremes (Fear & Greed under 20 or over 80, and whether your side is with the crowd), whole-market 24h move against your side, BTC dominance direction for ETH/BNB plans, chasing a 7%+ day, whether the last 24h move is bigger than your liquidation distance (about 100 / leverage %), high leverage with no stop loss, and risk/reward under 1.

### Set up the keys (beginner steps)
**A. CoinMarketCap key (live data)**
1. Create a free account at https://coinmarketcap.com/api/ and copy your API key from the dashboard.
2. For the hackathon: register on the hackathon's DoraHacks page and enter **the same email as your CoinMarketCap account**. That upgrades your own key to the free **Startup** tier until the event closes (this unlocks gainers/losers and trending).
3. In Vercel: your `flowplan` project → **Settings** → **Environment Variables** → name `CMC_API_KEY`, value = your key → tick Production (and Preview) → **Save**.

**B. Free Groq key (chat AI, optional)**
1. Sign up at https://console.groq.com and open **API Keys** → **Create API Key**. Copy it.
2. In Vercel add `OPENAI_API_KEY` = your Groq key. (The name says OpenAI, but Groq speaks the same protocol.)
3. You do not need to set `OPENAI_BASE_URL` or `OPENAI_MODEL`: they default to Groq and `openai/gpt-oss-120b`. Groq's free plan has small limits (about 30 requests a minute and 8K tokens a minute at the time of writing), and Groq retires models from time to time. If the chat stops working, check Groq's model list and set `OPENAI_MODEL` (for example `openai/gpt-oss-20b`).
4. **Redeploy**: Deployments → ⋯ on the latest deployment → **Redeploy**.

**Local testing on Windows:** create a file named `.env.local` in the project folder (it is git-ignored) with these lines, then run `npm run dev`:
```
CMC_API_KEY=your_cmc_key_here
OPENAI_API_KEY=your_groq_key_here
```
Never commit `.env.local`, never paste keys into code, and never share them. If a key leaks, rotate it in the CoinMarketCap or Groq dashboard.

### Hackathon submission checklist
- Public GitHub repo (this one), deployed link (https://flowplan-rust.vercel.app), a short screen recording of Hertz AI answering with live CMC data.
- Name the endpoints (table above) and show a real API call and response (the "Data used" list and the recording).
- Pick the track **AI Agents and Automation**, add a short note on what the CMC API made possible and where it got in the way, and post on X with your DoraHacks link and `#BuildwithCMC`.
- Submissions close **9 Dec 2026, 23:59 UTC** (10 Dec 00:59 Africa/Lagos).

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
  api/ai/route.ts      Hertz AI market agent chat (OPENAI_API_KEY, plus CMC data; never commit keys)
  api/cmc/brief/route.ts  Server route: cached CoinMarketCap snapshot (CMC_API_KEY)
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
  ai.ts                 Hertz AI prompt, provider defaults (Groq) and input sanitizers
  cmc.ts                CoinMarketCap fetch, parsers and 3-minute cache (server only)
  brief.ts              Rule-based market brief + prompt block (pure functions)
  wallet.ts             BSC chain + USDT balance helpers (viem)
tests/                  Unit tests (math, alerts, CMC parsers, agent route)
public/                 Logo + fonts
```

USDT on BNB Smart Chain: `0x55d398326f99059fF775485246999027B3197955` (18 decimals, read from the token contract).

Made with 💙 for the HertzFlow community.
