import { NextResponse } from "next/server";
import { getCmcSnapshot } from "@/lib/cmc";

// Server-side only: CMC_API_KEY is read inside lib/cmc.ts and never sent to the browser.
// Responses come from a shared 3-minute in-memory cache, so many visitors cost only a few CMC credits.
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await getCmcSnapshot();
  return NextResponse.json(
    { configured: r.configured, available: r.available, message: r.message, snapshot: r.snapshot },
    { headers: { "Cache-Control": r.available ? "public, s-maxage=60, stale-while-revalidate=120" : "no-store" } },
  );
}
