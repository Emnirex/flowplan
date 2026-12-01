import { NextResponse } from "next/server";
import { aiBaseUrl, aiConfigured, aiModel, buildSystemPrompt, sanitizeMessages, sanitizePlan } from "@/lib/ai";

export const dynamic = "force-dynamic";

const NOT_CONFIGURED =
  "Hertz AI isn’t set up yet. The site owner needs to add an OPENAI_API_KEY in the hosting settings (Vercel → Environment Variables), then redeploy.";

export async function GET() {
  return NextResponse.json(
    { configured: aiConfigured() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  if (!aiConfigured()) {
    return NextResponse.json({ configured: false, error: NOT_CONFIGURED }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "That request wasn’t valid. Try again." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const messages = sanitizeMessages((body as { messages?: unknown }).messages);
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "Please type a question first." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const plan = sanitizePlan((body as { plan?: unknown }).plan);
  const key = process.env.OPENAI_API_KEY!.trim();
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
        model: aiModel(),
        stream: true,
        temperature: 0.4,
        messages: [{ role: "system", content: buildSystemPrompt(plan) }, ...messages],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return NextResponse.json(
      { error: "Hertz AI couldn’t reach the language model. Check the API key and try again in a moment." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: "Hertz AI had trouble answering just now. The API key or model may be wrong — try again after checking the hosting settings." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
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
    },
  });
}
