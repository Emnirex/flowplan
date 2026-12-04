import { NextResponse } from "next/server";
import { aiBaseUrl, aiConfigured, aiExtraParams, aiModel, buildSystemPrompt, sanitizeMessages, sanitizePlan } from "@/lib/ai";
import { AGENT_RULES, checksForPrompt, dataUsed, formatSnapshotForPrompt } from "@/lib/brief";
import { cmcConfigured, getCmcSnapshot } from "@/lib/cmc";

export const dynamic = "force-dynamic";

const NOT_CONFIGURED =
  "Hertz AI chat isn’t set up yet. The site owner needs to add OPENAI_API_KEY (a free Groq key works) in the hosting settings (Vercel → Environment Variables), then redeploy.";
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  return NextResponse.json({ configured: aiConfigured(), cmcConfigured: cmcConfigured() }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  if (!aiConfigured()) {
    return NextResponse.json({ configured: false, error: NOT_CONFIGURED }, { status: 503, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "That request wasn’t valid. Try again." }, { status: 400, headers: NO_STORE });
  }

  const messages = sanitizeMessages((body as { messages?: unknown }).messages);
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "Please type a question first." }, { status: 400, headers: NO_STORE });
  }
  const plan = sanitizePlan((body as { plan?: unknown }).plan);

  // Live market data is fetched here, server-side, from the shared 3-minute cache. The client never sends it.
  const cmc = await getCmcSnapshot();
  const market = [
    formatSnapshotForPrompt(cmc.snapshot, cmc.message),
    checksForPrompt(cmc.snapshot, plan),
    AGENT_RULES,
  ].filter(Boolean).join("\n\n");

  const key = process.env.OPENAI_API_KEY!.trim();
  const model = aiModel();
  const url = `${aiBaseUrl()}/chat/completions`;

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify({
        model,
        stream: true,
        temperature: 0.3,
        max_tokens: 900,
        ...aiExtraParams(model),
        messages: [{ role: "system", content: buildSystemPrompt(plan, market) }, ...messages],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return NextResponse.json(
      { error: "Hertz AI couldn’t reach the language model. Check the API key and try again in a moment." },
      { status: 502, headers: NO_STORE },
    );
  }

  if (!upstream.ok || !upstream.body) {
    const msg = upstream.status === 429
      ? "The free AI limit was reached for now. Wait a minute and try again, or use the quick buttons (they work without AI)."
      : "Hertz AI had trouble answering just now. The API key or model may be wrong — check the hosting settings and try again.";
    return NextResponse.json({ error: msg }, { status: upstream.status === 429 ? 429 : 502, headers: NO_STORE });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.body.getReader();
  const stream = new ReadableStream({
    async start(controller) {
      let buf = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const data = trimmed.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const json = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
              const token = json.choices?.[0]?.delta?.content;
              if (token) controller.enqueue(encoder.encode(token));
            } catch {
              /* ignore a partial SSE line */
            }
          }
        }
      } catch {
        /* client aborted or upstream dropped */
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      // What the answer was grounded in, for the "Data used" line in the UI.
      "X-CMC-Used": dataUsed(cmc.snapshot).join(",") || "none",
      "X-CMC-At": String(cmc.snapshot?.fetchedAt ?? 0),
    },
  });
}
