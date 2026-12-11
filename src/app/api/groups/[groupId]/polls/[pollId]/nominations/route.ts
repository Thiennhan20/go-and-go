import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";

const nominateSchema = z.object({
  source: z.enum(["google", "manual"]),
  googlePlaceId: z.string().trim().min(1).nullable().optional(),
  manualName: z.string().trim().min(1).max(120).nullable().optional(),
  manualAddress: z.string().trim().max(200).nullable().optional(),
  category: z.enum(["restaurant", "cafe", "takeaway", "convenience", "other"]).default("restaurant"),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const body = await req.json();
    const input = nominateSchema.parse(body);
    const repo = getRepository();
    const pollDetail = await repo.nominatePlace(groupId, pollId, input);
    return NextResponse.json({ pollDetail }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

