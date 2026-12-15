import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";
import {
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
} from "@/lib/security/room-password";

const updateGroupSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  visibility: z.enum(["public", "private"]).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  meetingLat: z.number().min(-90).max(90).nullable().optional(),
  meetingLng: z.number().min(-180).max(180).nullable().optional(),
  meetingLabel: z.string().trim().max(160).nullable().optional(),
  searchRadiusM: z.number().int().min(200).max(10000).optional(),
  roomPassword: z
    .string()
    .trim()
    .min(ROOM_PASSWORD_MIN_LENGTH, `Mật khẩu phòng cần từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`)
    .max(ROOM_PASSWORD_MAX_LENGTH, `Mật khẩu phòng tối đa ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`)
    .optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const overview = await repo.getGroupOverview(groupId);
    return noStoreJson(overview);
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
    return noStoreJson({ group });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    await repo.deleteGroup(groupId);
    return noStoreJson({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
