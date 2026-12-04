import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL, aiBaseUrl, aiExtraParams, aiModel } from "../lib/ai";
import { resetCmcCache } from "../lib/cmc";
import { GET as aiGet, POST as aiPost } from "../app/api/ai/route";
import { GET as briefGet } from "../app/api/cmc/brief/route";

const ok = { error_code: 0, error_message: null };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const sse = () => new Response('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\ndata: {"choices":[{"delta":{"content":"trader"}}]}\n\ndata: [DONE]\n\n', { status: 200 });

function cmcRoute(url: string): Response {
  if (url.includes("fear-and-greed")) return json({ data: { value: 77, value_classification: "Greed", update_time: "x" }, status: ok });
  if (url.includes("global-metrics")) return json({ data: { btc_dominance: 57.5, quote: { USD: { total_market_cap: 3e12, total_market_cap_yesterday_percentage_change: 1.1 } } }, status: ok });
  if (url.includes("cryptocurrency/quotes")) return json({ data: [{ symbol: "BTC", name: "Bitcoin", quote: [{ symbol: "USD", price: 91234, percent_change_24h: 2.5 }] }], status: ok });
  return json({ data: [], status: ok });
}

const req = (body: unknown) => new Request("http://x/api/ai", { method: "POST", body: JSON.stringify(body) });
const ask = { messages: [{ role: "user", content: "market brief" }], plan: { symbol: "BTC/USD", side: "long", leverage: 25 } };

describe("AI defaults", () => {
  beforeEach(() => vi.unstubAllEnvs());
  afterEach(() => vi.unstubAllEnvs());
  it("defaults to the free Groq OpenAI-compatible endpoint and a current Groq model", () => {
    vi.stubEnv("OPENAI_BASE_URL", ""); vi.stubEnv("OPENAI_MODEL", "");
    expect(aiBaseUrl()).toBe("https://api.groq.com/openai/v1");
    expect(aiModel()).toBe("openai/gpt-oss-120b");
    expect(DEFAULT_AI_BASE_URL).toContain("groq.com");
    expect(DEFAULT_AI_MODEL).toBe("openai/gpt-oss-120b");
  });
  it("can be pointed at another provider, and only adds reasoning_effort for gpt-oss", () => {
    vi.stubEnv("OPENAI_BASE_URL", "https://api.openai.com/v1/"); vi.stubEnv("OPENAI_MODEL", "gpt-4o-mini");
    expect(aiBaseUrl()).toBe("https://api.openai.com/v1");
    expect(aiModel()).toBe("gpt-4o-mini");
    expect(aiExtraParams("gpt-4o-mini")).toEqual({});
    expect(aiExtraParams("openai/gpt-oss-20b")).toEqual({ reasoning_effort: "low" });
  });
});

describe("/api/cmc/brief", () => {
  beforeEach(() => { resetCmcCache(); vi.unstubAllEnvs(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it("returns an unavailable state, not numbers, when CMC_API_KEY is missing", async () => {
    vi.stubEnv("CMC_API_KEY", "");
    const body = await (await briefGet()).json();
    expect(body).toMatchObject({ configured: false, available: false, snapshot: null });
    expect(body.message).toContain("CMC_API_KEY");
  });
  it("never includes the key in its response", async () => {
    vi.stubEnv("CMC_API_KEY", "super-secret-cmc-key");
    vi.stubGlobal("fetch", vi.fn(async (u: string) => cmcRoute(u)));
    const text = await (await briefGet()).text();
    expect(text).toContain("91234");
    expect(text).not.toContain("super-secret-cmc-key");
  });
});

describe("/api/ai (market agent)", () => {
  beforeEach(() => { resetCmcCache(); vi.unstubAllEnvs(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("reports config flags without leaking keys", async () => {
    vi.stubEnv("OPENAI_API_KEY", "gsk_secret"); vi.stubEnv("CMC_API_KEY", "");
    const body = await (await aiGet()).json();
    expect(body).toEqual({ configured: true, cmcConfigured: false });
  });

  it("503s with a friendly message when no AI key is set", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    const res = await aiPost(req(ask));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain("OPENAI_API_KEY");
  });

  it("grounds the model call in server-fetched CMC data and streams the reply", async () => {
    vi.stubEnv("OPENAI_API_KEY", "gsk_secret"); vi.stubEnv("CMC_API_KEY", "cmc_secret");
    vi.stubEnv("OPENAI_BASE_URL", ""); vi.stubEnv("OPENAI_MODEL", "");
    let sent: { url: string; init: RequestInit } | null = null;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init: RequestInit) => {
      if (u.includes("coinmarketcap.com")) return cmcRoute(u);
      sent = { url: u, init };
      return sse();
    }));
    const res = await aiPost(req(ask));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("Hello trader");
    expect(res.headers.get("X-CMC-Used")).toContain("fng");
    expect(res.headers.get("X-CMC-Used")).toContain("quotes");
    const s = sent!;
    expect(s.url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect((s.init.headers as Record<string, string>).Authorization).toBe("Bearer gsk_secret");
    const body = JSON.parse(String(s.init.body));
    expect(body.model).toBe("openai/gpt-oss-120b");
    expect(body.reasoning_effort).toBe("low");
    const system = body.messages[0].content as string;
    expect(system).toContain("Fear & Greed: 77/100 (Greed)");
    expect(system).toContain("BTC: $91,234");
    expect(system).toContain("Data from CoinMarketCap");
    expect(system).toContain("At 25x your liquidation is about 4.00% away"); // pre-computed checks present
    expect(JSON.stringify(body)).not.toContain("cmc_secret");
    expect(JSON.stringify(body)).not.toContain("gsk_secret");
  });

  it("tells the model CMC is unavailable when no CMC key is set", async () => {
    vi.stubEnv("OPENAI_API_KEY", "gsk_secret"); vi.stubEnv("CMC_API_KEY", "");
    let sentBody = "";
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: RequestInit) => { sentBody = String(init.body); return sse(); }));
    const res = await aiPost(req(ask));
    await res.text();
    expect(res.headers.get("X-CMC-Used")).toBe("none");
    const system = JSON.parse(sentBody).messages[0].content as string;
    expect(system).toContain("CMC LIVE DATA: UNAVAILABLE");
    expect(system).not.toContain("Fear & Greed:");
  });

  it("maps a provider rate limit to a friendly 429", async () => {
    vi.stubEnv("OPENAI_API_KEY", "gsk_secret"); vi.stubEnv("CMC_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 429 })));
    const res = await aiPost(req(ask));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toContain("free AI limit");
  });
});
