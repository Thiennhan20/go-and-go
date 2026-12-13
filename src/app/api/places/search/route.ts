import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { searchNearbyPlaces, searchTextPlaces } from "@/lib/google/places-server";

const searchSchema = z.object({
  groupId: z.string().min(1),
  query: z.string().trim().max(100).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().int().min(200).max(10000).default(1000),
  category: z
    .enum(["all", "restaurant", "cafe", "takeaway", "convenience"])
    .default("all"),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const input = searchSchema.parse(body);

    const repo = getRepository();
    const { userId } = await repo.verifyPlacesAccess(input.groupId);

    const [userLimit, groupLimit] = await Promise.all([
      checkSlidingRateLimit(`places:user:${userId}`, 15, 60_000),
      checkSlidingRateLimit(`places:group:${input.groupId}`, 40, 60_000),
    ]);
    if (!userLimit.allowed || !groupLimit.allowed) {
      const retryAfter = Math.max(userLimit.retryAfterSeconds, groupLimit.retryAfterSeconds);
      return NextResponse.json(
        {
          status: "rate_limited",
          source: input.query ? "text" : "nearby",
          message: `Bạn tìm kiếm hơi nhanh, vui lòng đợi ${retryAfter} giây rồi thử lại hoặc thêm quán thủ công.`,
          results: [],
        },
        { status: 429 },
      );
    }

    const result = input.query
      ? await searchTextPlaces({
          query: input.query,
          lat: input.lat,
          lng: input.lng,
          radiusM: input.radiusM,
          category: input.category,
        })
      : await searchNearbyPlaces({
          lat: input.lat,
          lng: input.lng,
          radiusM: input.radiusM,
          category: input.category,
        });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

