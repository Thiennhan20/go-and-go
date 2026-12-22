import { NextResponse } from "next/server";
import { getActiveSeasonalPayload } from "@/lib/data/seasonal";

export async function GET() {
  const payload = await getActiveSeasonalPayload();
  const res = NextResponse.json(payload);
  res.headers.set("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
  return res;
}

