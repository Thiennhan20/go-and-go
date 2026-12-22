import { isCloudflareAiAvailable } from "@/lib/ai/cloudflare-ai";
import { getActiveSeasonalPayload } from "@/lib/data/seasonal";
import { AppError } from "@/lib/data/repository";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "@/lib/domain/pagination";
import { isRoomExpired } from "@/lib/domain/room-expiry";
import type { PaginatedResult, RoomVisibility } from "@/lib/domain/types";
import { getAdminUserIds, isGeminiConfigured, isR2Configured } from "@/lib/env";
import { invalidatePublicCaches } from "@/lib/redis/app-cache";
import { getRedisClient } from "@/lib/redis/client";
import {
  type AdminRole,
  type AdminSession,
  recordAdminAuditLog,
} from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import { deleteObjectsFromR2InBatches } from "@/lib/storage/r2";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminDirectoryEntry {
  userId: string;
  role: AdminRole;
  note: string | null;
  displayName: string;
  email: string;
  hasEnvKey: boolean;
  createdAt: string;
}

export interface AdminAuditLogItem {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface AdminDashboardStats {
  counts: {
    totalUsers: number;
    totalRooms: number;
    activeRooms: number;
    expiredRooms: number;
    totalPhotos: number;
    totalComments: number;
  };
  health: {
    database: "ok" | "error";
    cache: "ok" | "unconfigured" | "degraded";
    storage: "ok" | "unconfigured";
    dualKeyEnabled: boolean;
    allowlistCount: number;
    seasonal: {
      geminiConfigured: boolean;
      cloudflareAiConfigured: boolean;
      activeEventName: string | null;
      globalEnabled: boolean;
    };
  };
  adminDirectory: AdminDirectoryEntry[];
  recentAuditLogs: AdminAuditLogItem[];
}

export interface AdminRoomListItem {
  id: string;
  name: string;
  description: string | null;
  visibility: RoomVisibility;
  hasPassword: boolean;
  meetingLabel: string | null;
  createdBy: string;
  creatorName: string;
  creatorEmail: string;
  memberCount: number;
  photoCount: number;
  expiresAt: string;
  isExpired: boolean;
  createdAt: string;
}

function mapAuditRow(row: {
  id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}): AdminAuditLogItem {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorEmail: row.actor_email,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    metadata: row.metadata ?? {},
    ipAddress: row.ip_address,
    createdAt: row.created_at,
  };
}

export async function getAdminDashboardStats(
  adminClient: AdminClient,
): Promise<AdminDashboardStats> {
  const nowIso = new Date().toISOString();
  const allowlist = getAdminUserIds();

  const [
    usersCountRes,
    totalRoomsRes,
    activeRoomsRes,
    photosCountRes,
    commentsCountRes,
    adminRowsRes,
    recentLogsRes,
    redisStatus,
    seasonalStatus,
  ] = await Promise.all([
    adminClient.from("profiles").select("id", { count: "exact", head: true }),
    adminClient.from("groups").select("id", { count: "exact", head: true }),
    adminClient
      .from("groups")
      .select("id", { count: "exact", head: true })
      .gt("expires_at", nowIso),
    adminClient.from("lunch_photos").select("id", { count: "exact", head: true }),
    adminClient.from("room_comments").select("id", { count: "exact", head: true }),
    adminClient
      .from("admin_users")
      .select("user_id, role, note, created_at")
      .order("created_at", { ascending: true }),
    adminClient
      .from("admin_audit_logs")
      .select("id, actor_user_id, actor_email, action, target_type, target_id, metadata, ip_address, created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(8),
    (async (): Promise<"ok" | "unconfigured" | "degraded"> => {
      const redis = getRedisClient();
      if (!redis) return "unconfigured";
      try {
        const pong = await redis.ping();
        return pong === "PONG" ? "ok" : "degraded";
      } catch {
        return "degraded";
      }
    })(),
    (async () => {
      const [cloudflareAiConfigured, settingsRes, activePayload] = await Promise.all([
        isCloudflareAiAvailable().catch(() => false),
        adminClient
          .from("seasonal_settings")
          .select("global_enabled")
          .eq("id", 1)
          .maybeSingle()
          .then(
            (res) => res,
            () => ({ data: null }),
          ),
        getActiveSeasonalPayload().catch(() => null),
      ]);
      const globalEnabled =
        (settingsRes.data as { global_enabled?: boolean } | null)?.global_enabled ?? true;
      return {
        geminiConfigured: isGeminiConfigured(),
        cloudflareAiConfigured,
        activeEventName: activePayload?.active ? activePayload.name : null,
        globalEnabled,
      };
    })(),
  ]);

  const rawAdmins = (adminRowsRes.data ?? []) as Array<{
    user_id: string;
    role: AdminRole;
    note: string | null;
    created_at: string;
  }>;

  const adminIds = rawAdmins.map((a) => a.user_id);
  const { data: adminProfiles } =
    adminIds.length > 0
      ? await adminClient
          .from("profiles")
          .select("id, display_name, email")
          .in("id", adminIds)
      : { data: [] };

  const profileById = new Map(
    ((adminProfiles ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>).map(
      (p) => [p.id, p],
    ),
  );

  const totalRooms = totalRoomsRes.count ?? 0;
  const activeRooms = activeRoomsRes.count ?? 0;

  return {
    counts: {
      totalUsers: usersCountRes.count ?? 0,
      totalRooms,
      activeRooms,
      expiredRooms: Math.max(0, totalRooms - activeRooms),
      totalPhotos: photosCountRes.count ?? 0,
      totalComments: commentsCountRes.count ?? 0,
    },
    health: {
      database: usersCountRes.error || totalRoomsRes.error ? "error" : "ok",
      cache: redisStatus,
      storage: isR2Configured() ? "ok" : "unconfigured",
      dualKeyEnabled: allowlist.size > 0,
      allowlistCount: allowlist.size,
      seasonal: seasonalStatus,
    },
    adminDirectory: rawAdmins.map((a) => {
      const profile = profileById.get(a.user_id);
      return {
        userId: a.user_id,
        role: a.role,
        note: a.note,
        displayName: profile?.display_name?.trim() || "Chưa đặt tên",
        email: profile?.email?.trim() || "",
        hasEnvKey: allowlist.has(a.user_id.toLowerCase()),
        createdAt: a.created_at,
      };
    }),
    recentAuditLogs: ((recentLogsRes.data ?? []) as Array<Parameters<typeof mapAuditRow>[0]>).map(
      mapAuditRow,
    ),
  };
}

export interface ListAdminRoomsOptions {
  q?: string | null;
  visibility?: "all" | "public" | "private";
  status?: "all" | "active" | "expired";
  cursor?: string | null;
  limit?: number;
}

export async function listAdminRooms(
  adminClient: AdminClient,
  options: ListAdminRoomsOptions = {},
): Promise<PaginatedResult<AdminRoomListItem>> {
  const limit = clampPageLimit(options.limit, 20, 40);
  const nowIso = new Date().toISOString();

  let query = adminClient
    .from("groups")
    .select(
      "id, name, description, visibility, has_password, meeting_label, created_by, expires_at, created_at",
    );

  if (options.visibility === "public" || options.visibility === "private") {
    query = query.eq("visibility", options.visibility);
  }
  if (options.status === "active") {
    query = query.gt("expires_at", nowIso);
  } else if (options.status === "expired") {
    query = query.lte("expires_at", nowIso);
  }

  const token = options.q ? sanitizeSearchToken(options.q) : "";
  if (token) {
    query = query.ilike("name", `%${token}%`);
  }

  const cursor = decodeTimeIdCursor(options.cursor);
  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) {
    throw new AppError("ADMIN_ROOMS_QUERY_FAILED", "Không thể tải danh sách phòng.", 500);
  }

  type DbAdminGroupRow = {
    id: string;
    name: string;
    description: string | null;
    visibility: RoomVisibility;
    has_password: boolean | null;
    meeting_label: string | null;
    created_by: string;
    expires_at: string | null;
    created_at: string;
  };

  const rawRows = (data ?? []) as DbAdminGroupRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const groupIds = pageRows.map((g) => g.id);
  const creatorIds = Array.from(new Set(pageRows.map((g) => g.created_by).filter(Boolean)));

  const [{ data: creatorRows }, { data: statsRows }] = await Promise.all([
    creatorIds.length > 0
      ? adminClient
          .from("profiles")
          .select("id, display_name, email")
          .in("id", creatorIds)
      : Promise.resolve({ data: [] }),
    adminClient.rpc("rpc_lobby_room_stats", { p_group_ids: groupIds }),
  ]);

  const creatorMap = new Map(
    ((creatorRows ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>).map(
      (c) => [c.id, c],
    ),
  );
  const statsMap = new Map(
    (
      (statsRows ?? []) as Array<{
        group_id: string;
        member_count: number | string;
        photo_count: number | string;
      }>
    ).map((s) => [
      s.group_id,
      {
        memberCount: Number(s.member_count ?? 0),
        photoCount: Number(s.photo_count ?? 0),
      },
    ]),
  );

  const items: AdminRoomListItem[] = pageRows.map((g) => {
    const creator = creatorMap.get(g.created_by);
    const stat = statsMap.get(g.id);
    const expiresAt =
      g.expires_at ?? new Date(new Date(g.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString();

    return {
      id: g.id,
      name: g.name,
      description: g.description,
      visibility: g.visibility ?? "public",
      hasPassword: Boolean(g.has_password),
      meetingLabel: g.meeting_label,
      createdBy: g.created_by,
      creatorName: creator?.display_name?.trim() || "Thành viên",
      creatorEmail: creator?.email?.trim() || "",
      memberCount: stat?.memberCount ?? 0,
      photoCount: stat?.photoCount ?? 0,
      expiresAt,
      isExpired: isRoomExpired(expiresAt),
      createdAt: g.created_at,
    };
  });

  return { items, nextCursor, hasMore };
}

export async function deleteAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<{ deletedRoomId: string; deletedName: string; mediaCount: number }> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const [{ data: groupRow }, { data: photoRows }] = await Promise.all([
    adminClient
      .from("groups")
      .select("id, name, visibility, created_by, cover_storage_path")
      .eq("id", groupId)
      .maybeSingle(),
    adminClient
      .from("lunch_photos")
      .select("storage_path, thumbnail_storage_path")
      .eq("group_id", groupId),
  ]);

  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần xóa.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    name: string;
    visibility: string;
    created_by: string;
    cover_storage_path?: string | null;
  };

  const { error: deleteErr } = await adminClient.from("groups").delete().eq("id", groupId);
  if (deleteErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể xóa phòng này.", 500);
  }

  const keySet = new Set<string>();
  if (typedGroup.cover_storage_path) keySet.add(typedGroup.cover_storage_path);
  for (const row of (photoRows ?? []) as Array<{
    storage_path?: string | null;
    thumbnail_storage_path?: string | null;
  }>) {
    if (row.storage_path) keySet.add(row.storage_path);
    if (row.thumbnail_storage_path) keySet.add(row.thumbnail_storage_path);
  }

  if (keySet.size > 0) {
    const keys = Array.from(keySet);
    runInBackground(async () => {
      await deleteObjectsFromR2InBatches(keys, 10);
    });
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.delete",
      targetType: "group",
      targetId: groupId,
      metadata: {
        name: typedGroup.name,
        visibility: typedGroup.visibility,
        createdBy: typedGroup.created_by,
        r2KeysQueued: keySet.size,
      },
      req,
    }),
  ]);

  return {
    deletedRoomId: groupId,
    deletedName: typedGroup.name,
    mediaCount: keySet.size,
  };
}

export async function listAdminAuditLogs(
  adminClient: AdminClient,
  options: {
    action?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<PaginatedResult<AdminAuditLogItem>> {
  const limit = clampPageLimit(options.limit, 25, 50);

  let query = adminClient
    .from("admin_audit_logs")
    .select(
      "id, actor_user_id, actor_email, action, target_type, target_id, metadata, ip_address, created_at",
    );

  const actionFilter = options.action?.trim();
  if (actionFilter && actionFilter !== "all") {
    query = query.eq("action", actionFilter);
  }

  const cursor = decodeTimeIdCursor(options.cursor);
  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) {
    throw new AppError("ADMIN_AUDIT_QUERY_FAILED", "Không thể tải nhật ký quản trị.", 500);
  }

  const rawRows = (data ?? []) as Array<Parameters<typeof mapAuditRow>[0]>;
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  return {
    items: pageRows.map(mapAuditRow),
    nextCursor,
    hasMore,
  };
}

