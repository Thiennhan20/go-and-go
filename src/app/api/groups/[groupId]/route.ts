import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";

const updateGroupSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  visibility: z.enum(["public", "private"]).optional(),
  sessionType: z.enum(["morning", "lunch", "afternoon", "evening", "hangout"]).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  meetingLat: z.number().min(-90).max(90).nullable().optional(),
  meetingLng: z.number().min(-180).max(180).nullable().optional(),
  meetingLabel: z.string().trim().max(160).nullable().optional(),
  searchRadiusM: z.number().int().min(200).max(10000).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const overview = await repo.getGroupOverview(groupId);
    return NextResponse.json(overview);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const body = await req.json();
    const input = updateGroupSchema.parse(body);
    const repo = getRepository();
    const group = await repo.updateGroup(groupId, input);
    return NextResponse.json({ group });
  } catch (err) {
    return handleApiError(err);
  }
}
