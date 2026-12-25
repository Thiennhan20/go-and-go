import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  banAdminUser,
  getAdminUserDetail,
  hardDeleteAdminUser,
  restoreAdminUser,
  runAdminUserAuthAction,
  softDeleteAdminUser,
  unbanAdminUser,
  updateAdminUserProfile,
} from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const patchUserSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_profile"),
    displayName: z.string().trim().min(1).max(50).optional(),
    removeAvatar: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("ban"),
    durationHours: z.number().int().min(1).max(8760).nullable().optional(),
    permanent: z.boolean().optional(),
    reason: z.string().trim().max(240).nullable().optional(),
  }),
  z.object({
    action: z.literal("unban"),
  }),
  z.object({
    action: z.literal("restore"),
    restoreOwnedRooms: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("verify_email"),
  }),
  z.object({
    action: z.literal("generate_reset_link"),
  }),
  z.object({
    action: z.literal("signout_all"),
  }),
]);

const deleteUserSchema = z.object({
  deleteOwnedRooms: z.boolean().optional(),
  permanent: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const admin = await requireAdminApi();
    const { userId } = await context.params;
    const detail = await getAdminUserDetail(admin.adminClient, userId);
    return noStoreJson(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "user-mutate",
      maxHits: 40,
      windowMs: 5 * 60_000,
    });
    const { userId } = await context.params;
    const body = patchUserSchema.parse(await req.json());

    if (body.action === "update_profile") {
      const detail = await updateAdminUserProfile(
        admin.adminClient,
        admin,
        userId,
        { displayName: body.displayName, removeAvatar: body.removeAvatar },
        req,
      );
      return noStoreJson({ detail });
    }

    if (body.action === "ban") {
      const detail = await banAdminUser(
        admin.adminClient,
        admin,
        userId,
        {
          durationHours: body.durationHours,
          permanent: body.permanent,
          reason: body.reason,
        },
        req,
      );
      return noStoreJson({ detail });
    }

    if (body.action === "unban") {
      const detail = await unbanAdminUser(admin.adminClient, admin, userId, req);
      return noStoreJson({ detail });
    }

    if (body.action === "restore") {
      const detail = await restoreAdminUser(
        admin.adminClient,
        admin,
        userId,
        { restoreOwnedRooms: body.restoreOwnedRooms },
        req,
      );
      return noStoreJson({ detail });
    }

    const result = await runAdminUserAuthAction(
      admin.adminClient,
      admin,
      userId,
      body.action,
      req,
    );
    const detail = await getAdminUserDetail(admin.adminClient, userId);
    return noStoreJson({ ...result, detail });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const { userId } = await context.params;
    const body = deleteUserSchema.parse(await req.json().catch(() => ({})));

    if (body.permanent) {
      const admin = await requireAdminApi(req, {
        requireSuperAdmin: true,
        rateLimitBucket: "user-hard-delete",
        maxHits: 15,
        windowMs: 10 * 60_000,
      });
      const result = await hardDeleteAdminUser(
        admin.adminClient,
        admin,
        userId,
        { deleteOwnedRooms: body.deleteOwnedRooms },
        req,
      );
      return noStoreJson({ ok: true, permanent: true, ...result });
    }

    const admin = await requireAdminApi(req, {
      rateLimitBucket: "user-delete",
      maxHits: 20,
      windowMs: 10 * 60_000,
    });
    const result = await softDeleteAdminUser(
      admin.adminClient,
      admin,
      userId,
      { deleteOwnedRooms: body.deleteOwnedRooms },
      req,
    );
    return noStoreJson({ ok: true, permanent: false, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
