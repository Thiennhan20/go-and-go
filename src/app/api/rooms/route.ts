import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";
import { clampPageLimit } from "@/lib/domain/pagination";
import type { RoomVisibility, SessionType } from "@/lib/domain/types";

const VALID_SESSIONS = new Set<string>(["all", "morning", "lunch", "afternoon", "evening", "hangout"]);
const VALID_VISIBILITIES = new Set<string>(["all", "public", "private"]);

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor");
    const limit = clampPageLimit(searchParams.get("limit"), 8, 24);
    const q = searchParams.get("q");
    const rawSession = searchParams.get("session") || "all";
    const session = (VALID_SESSIONS.has(rawSession) ? rawSession : "all") as SessionType | "all";
    const rawVisibility = searchParams.get("visibility") || "all";
    const visibility = (VALID_VISIBILITIES.has(rawVisibility) ? rawVisibility : "all") as
      | RoomVisibility
      | "all";
    const showExpiredRaw = searchParams.get("showExpired");
    const showExpired = showExpiredRaw === "1" || showExpiredRaw === "true";
    const includeProfileRaw = searchParams.get("includeProfile");
    const includeProfile = !cursor && includeProfileRaw !== "0";

    const repo = getRepository();
    const [page, profile] = await Promise.all([
      repo.listLobbyRoomsPage({ cursor, limit, q, session, visibility, showExpired }),
      includeProfile ? repo.getCurrentProfile() : Promise.resolve(undefined),
    ]);

    return NextResponse.json({
      items: page.items,
      rooms: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      ...(includeProfile ? { profile } : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

