import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";

const createPlaceSchema = z.object({
  source: z.enum(["google", "manual"]),
  googlePlaceId: z.string().trim().min(1).nullable().optional(),
  manualName: z.string().trim().min(1).max(120).nullable().optional(),
  manualAddress: z.string().trim().max(200).nullable().optional(),
  category: z.enum(["restaurant", "cafe", "takeaway", "convenience", "other"]).default("restaurant"),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const places = await repo.listGroupPlaces(groupId);
    return NextResponse.json({ places });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const body = await req.json();
    const input = createPlaceSchema.parse(body);
    const repo = getRepository();
    const place = await repo.createOrGetPlace(groupId, input);
    return NextResponse.json({ place }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

