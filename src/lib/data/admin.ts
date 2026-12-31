import { isCloudflareAiAvailable } from "@/lib/ai/cloudflare-ai";
import { type AppSettingsDto, getRequestAppSettings } from "@/lib/data/app-settings";
import { AppError } from "@/lib/data/repository";
import { getRequestActiveSeasonalPayload } from "@/lib/data/seasonal";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "@/lib/domain/pagination";
import type { PaginatedResult } from "@/lib/domain/types";
import { getAdminUserIds, isGeminiConfigured, isR2Configured } from "@/lib/env";
import {
  getCachedAdminDashboardStats,
  setCachedAdminDashboardStats,
} from "@/lib/redis/app-cache";
import { getRedisClient } from "@/lib/redis/client";
import type { AdminRole, AdminSession } from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { AdminDirectoryEntry } from "./admin-team";

export {
  type AdminDirectoryEntry,
  grantAdminAccess,
  listAdminTeam,
  revokeAdminAccess,
  updateAdminTeamMember,
} from "./admin-team";
export {
  type AdminRoomDetailDto,
  type AdminRoomListItem,
  type AdminRoomsSort,
  bulkHardDeleteAdminRooms,
  bulkRestoreAdminRooms,
  bulkSoftDeleteAdminRooms,
  createAdminRoomInvite,
  getAdminRoomDetail,
  hardDeleteAdminRoom,
  listAdminRooms,
  purgeTrashedAdminRooms,
  removeAdminRoomMember,
  restoreAdminRoom,
  revokeAdminRoomInvites,
  softDeleteAdminRoom,
  transferAdminRoomOwner,
  updateAdminRoom,
} from "./admin-rooms";
export {
  type AdminUserDetailDto,
  type AdminUserListItem,
  type AdminUsersPageResult,
  banAdminUser,
  getAdminUserDetail,
  hardDeleteAdminUser,
  listAdminUsers,
  restoreAdminUser,
  runAdminUserAuthAction,
  softDeleteAdminUser,
  unbanAdminUser,
  updateAdminUserProfile,
} from "./admin-users";
export {
  type AdminContentReportItem,
  type AdminReportStatusFilter,
  type AdminReportsPageResult,
  listAdminContentReports,
  reviewAdminContentReport,
} from "./admin-reports";
export {
  type AdminModerationCommentItem,
  type AdminModerationPhotoItem,
  type AdminModerationStatusFilter,
  hardDeleteAdminComments,
  hardDeleteAdminPhotos,
  listAdminComments,
  listAdminPhotos,
  restoreAdminComments,
  restoreAdminPhotos,
  softDeleteAdminComments,
  softDeleteAdminPhotos,
} from "./admin-moderation";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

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
    bannedUsers: number;
    totalRooms: number;
    activeRooms: number;
    expiredRooms: number;
    totalPhotos: number;
    totalComments: number;
    totalPhotoBytes: number;
  };
  growth: {
    newUsers24h: number;
    newUsers7d: number;
    newRooms24h: number;
    newRooms7d: number;
    newPhotos24h: number;
    newPhotos7d: number;
  };
  trash: {
    users: number;
    rooms: number;
    photos: number;
    comments: number;
    photoBytes: number;
  };
  health: {
    database: "ok" | "error";
    cache: "ok" | "unconfigured" | "degraded";
    storage: "ok" | "unconfigured";
    r2CleanupQueue?: {
      queued: number;
      failed: number;
    };
    dualKeyEnabled: boolean;
    allowlistCount: number;
    seasonal: {
      geminiConfigured: boolean;
      cloudflareAiConfigured: boolean;
      activeEventName: string | null;
      globalEnabled: boolean;
    };
  };
  appSettings: AppSettingsDto;
  recentRooms: Array<{
    id: string;
    name: string;
    visibility: string;
    expiresAt: string;
    createdAt: string;
  }>;
  recentUsers: Array<{
    id: string;
    displayName: string;
    email: string;
    authProvider: string;
    createdAt: string;
  }>;
  adminDirectory: AdminDirectoryEntry[];
  recentAuditLogs: AdminAuditLogItem[];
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

interface DashboardStatsRpcPayload {
  total_users?: number | string;
  banned_users?: number | string;
  total_rooms?: number | string;
  active_rooms?: number | string;
  total_photos?: number | string;
  total_comments?: number | string;
  total_photo_bytes?: number | string;
  new_users_24h?: number | string;
  new_users_7d?: number | string;
  new_rooms_24h?: number | string;
  new_rooms_7d?: number | string;
  new_photos_24h?: number | string;
  new_photos_7d?: number | string;
  trash_users?: number | string;
  trash_rooms?: number | string;
  trash_photos?: number | string;
  trash_comments?: number | string;
  trash_photo_bytes?: number | string;
  r2_cleanup_queued?: number | string;
  r2_cleanup_failed?: number | string;
}

function toSafeCount(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

async function fetchDashboardCountsFallback(adminClient: AdminClient) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const since24hIso = new Date(nowMs - 24 * 3600_000).toISOString();
  const since7dIso = new Date(nowMs - 7 * 24 * 3600_000).toISOString();

  const [
    usersCountRes,
    bannedUsersRes,
    totalRoomsRes,
    activeRoomsRes,
    photosCountRes,
    commentsCountRes,
    newUsers24hRes,
    newUsers7dRes,
    newRooms24hRes,
    newRooms7dRes,
    newPhotos24hRes,
    newPhotos7dRes,
    totalPhotoBytes,
    trashUsersRes,
    trashRoomsRes,
    trashPhotosRes,
    trashCommentsRes,
    trashPhotoBytes,
    r2QueuedRes,
    r2FailedRes,
  ] = await Promise.all([
    adminClient.from("profiles").select("id", { count: "exact", head: true }).is("deleted_at", null),
    adminClient
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
      .gt("banned_until", nowIso)
      .then((r) => r, () => ({ count: 0, error: null })),
    adminClient.from("groups").select("id", { count: "exact", head: true }).is("deleted_at", null),
    adminClient
      .from("groups")
      .select("id", { count: "exact", head: true })
      .is("deleted_at", null)
      .gt("expires_at", nowIso),
    adminClient.from("lunch_photos").select("id", { count: "exact", head: true }).is("deleted_at", null),
    adminClient.from("room_comments").select("id", { count: "exact", head: true }).is("deleted_at", null),
    adminClient.from("profiles").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since24hIso),
    adminClient.from("profiles").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since7dIso),
    adminClient.from("groups").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since24hIso),
    adminClient.from("groups").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since7dIso),
    adminClient.from("lunch_photos").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since24hIso),
    adminClient.from("lunch_photos").select("id", { count: "exact", head: true }).is("deleted_at", null).gte("created_at", since7dIso),
    (async (): Promise<number> => {
      const rpcRes = await adminClient.rpc("rpc_admin_photo_storage_bytes");
      if (!rpcRes.error && rpcRes.data !== null && rpcRes.data !== undefined) {
        return Math.max(0, Number(rpcRes.data) || 0);
      }
      const fallbackRes = await adminClient
        .from("lunch_photos")
        .select("size_bytes")
        .is("deleted_at", null)
        .limit(2000);
      let sum = 0;
      for (const row of (fallbackRes.data ?? []) as Array<{ size_bytes?: number | null }>) {
        sum += Number(row.size_bytes ?? 0);
      }
      return sum;
    })(),
    adminClient.from("profiles").select("id", { count: "exact", head: true }).not("deleted_at", "is", null).then((r) => r, () => ({ count: 0, error: null })),
    adminClient.from("groups").select("id", { count: "exact", head: true }).not("deleted_at", "is", null).then((r) => r, () => ({ count: 0, error: null })),
    adminClient.from("lunch_photos").select("id", { count: "exact", head: true }).not("deleted_at", "is", null).then((r) => r, () => ({ count: 0, error: null })),
    adminClient.from("room_comments").select("id", { count: "exact", head: true }).not("deleted_at", "is", null).then((r) => r, () => ({ count: 0, error: null })),
    (async (): Promise<number> => {
      const rpcRes = await adminClient.rpc("rpc_admin_trash_photo_storage_bytes");
      if (!rpcRes.error && rpcRes.data !== null && rpcRes.data !== undefined) {
        return Math.max(0, Number(rpcRes.data) || 0);
      }
      return 0;
    })(),
    adminClient
      .from("r2_cleanup_queue")
      .select("id", { count: "exact", head: true })
      .in("status", ["queued", "processing"])
      .then((r) => r, () => ({ count: 0, error: null })),
    adminClient
      .from("r2_cleanup_queue")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed")
      .then((r) => r, () => ({ count: 0, error: null })),
  ]);

  const totalRooms = totalRoomsRes.count ?? 0;
  const activeRooms = activeRoomsRes.count ?? 0;

  return {
    dbError: Boolean(usersCountRes.error || totalRoomsRes.error),
    counts: {
      totalUsers: usersCountRes.count ?? 0,
      bannedUsers: bannedUsersRes.error ? 0 : (bannedUsersRes.count ?? 0),
      totalRooms,
      activeRooms,
      expiredRooms: Math.max(0, totalRooms - activeRooms),
      totalPhotos: photosCountRes.count ?? 0,
      totalComments: commentsCountRes.count ?? 0,
      totalPhotoBytes,
    },
    growth: {
      newUsers24h: newUsers24hRes.count ?? 0,
      newUsers7d: newUsers7dRes.count ?? 0,
      newRooms24h: newRooms24hRes.count ?? 0,
      newRooms7d: newRooms7dRes.count ?? 0,
      newPhotos24h: newPhotos24hRes.count ?? 0,
      newPhotos7d: newPhotos7dRes.count ?? 0,
    },
    trash: {
      users: trashUsersRes.error ? 0 : (trashUsersRes.count ?? 0),
      rooms: trashRoomsRes.error ? 0 : (trashRoomsRes.count ?? 0),
      photos: trashPhotosRes.error ? 0 : (trashPhotosRes.count ?? 0),
      comments: trashCommentsRes.error ? 0 : (trashCommentsRes.count ?? 0),
      photoBytes: trashPhotoBytes,
    },
    r2CleanupQueue: {
      queued: r2QueuedRes.error ? 0 : (r2QueuedRes.count ?? 0),
      failed: r2FailedRes.error ? 0 : (r2FailedRes.count ?? 0),
    },
  };
}

export async function getAdminDashboardStats(
  adminClient: AdminClient,
  currentAdmin?: Pick<AdminSession, "userId" | "displayName" | "email">,
  options?: { bypassCache?: boolean },
): Promise<AdminDashboardStats> {
  if (!options?.bypassCache) {
    const cached = await getCachedAdminDashboardStats<AdminDashboardStats>();
    if (cached && cached.counts && cached.health) {
      return cached;
    }
  }

  const allowlist = getAdminUserIds();

  const [
    statsBundle,
    recentRoomsRes,
    recentUsersRes,
    adminRowsRes,
    recentLogsRes,
    redisStatus,
    seasonalStatus,
    appSettings,
  ] = await Promise.all([
    (async () => {
      const rpcRes = await adminClient.rpc("rpc_admin_dashboard_stats");
      if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
        const d = rpcRes.data as DashboardStatsRpcPayload;
        const totalRooms = toSafeCount(d.total_rooms);
        const activeRooms = toSafeCount(d.active_rooms);
        return {
          dbError: false,
          counts: {
            totalUsers: toSafeCount(d.total_users),
            bannedUsers: toSafeCount(d.banned_users),
            totalRooms,
            activeRooms,
            expiredRooms: Math.max(0, totalRooms - activeRooms),
            totalPhotos: toSafeCount(d.total_photos),
            totalComments: toSafeCount(d.total_comments),
            totalPhotoBytes: toSafeCount(d.total_photo_bytes),
          },
          growth: {
            newUsers24h: toSafeCount(d.new_users_24h),
            newUsers7d: toSafeCount(d.new_users_7d),
            newRooms24h: toSafeCount(d.new_rooms_24h),
            newRooms7d: toSafeCount(d.new_rooms_7d),
            newPhotos24h: toSafeCount(d.new_photos_24h),
            newPhotos7d: toSafeCount(d.new_photos_7d),
          },
          trash: {
            users: toSafeCount(d.trash_users),
            rooms: toSafeCount(d.trash_rooms),
            photos: toSafeCount(d.trash_photos),
            comments: toSafeCount(d.trash_comments),
            photoBytes: toSafeCount(d.trash_photo_bytes),
          },
          r2CleanupQueue: {
            queued: toSafeCount(d.r2_cleanup_queued),
            failed: toSafeCount(d.r2_cleanup_failed),
          },
        };
      }
      return fetchDashboardCountsFallback(adminClient);
    })(),
    adminClient
      .from("groups")
      .select("id, name, visibility, expires_at, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(5),
    adminClient
      .from("profiles")
      .select("id, display_name, email, auth_provider, created_at")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(5),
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
      const [cloudflareAiConfigured, activePayload] = await Promise.all([
        isCloudflareAiAvailable().catch(() => false),
        getRequestActiveSeasonalPayload().catch(() => null),
      ]);
      let globalEnabled = true;
      if (!activePayload?.active) {
        const settingsRes = await adminClient
          .from("seasonal_settings")
          .select("global_enabled")
          .eq("id", 1)
          .maybeSingle()
          .then(
            (res) => res,
            () => ({ data: null }),
          );
        globalEnabled =
          (settingsRes.data as { global_enabled?: boolean } | null)?.global_enabled ?? true;
      }
      return {
        geminiConfigured: isGeminiConfigured(),
        cloudflareAiConfigured,
        activeEventName: activePayload?.active ? activePayload.name : null,
        globalEnabled,
      };
    })(),
    getRequestAppSettings(),
  ]);

  const rawAdmins = (adminRowsRes.data ?? []) as Array<{
    user_id: string;
    role: AdminRole;
    note: string | null;
    created_at: string;
  }>;

  const adminIds = rawAdmins.map((a) => a.user_id);
  const profileById = new Map<
    string,
    { id: string; display_name: string | null; email: string | null }
  >();
  if (currentAdmin) {
    profileById.set(currentAdmin.userId, {
      id: currentAdmin.userId,
      display_name: currentAdmin.displayName || null,
      email: currentAdmin.email || null,
    });
  }

  const missingAdminIds = adminIds.filter((id) => !profileById.has(id));
  if (missingAdminIds.length > 0) {
    const { data: adminProfiles } = await adminClient
      .from("profiles")
      .select("id, display_name, email")
      .in("id", missingAdminIds);
    for (const p of (adminProfiles ?? []) as Array<{
      id: string;
      display_name: string | null;
      email: string | null;
    }>) {
      profileById.set(p.id, p);
    }
  }

  const result: AdminDashboardStats = {
    counts: statsBundle.counts,
    growth: statsBundle.growth,
    trash: statsBundle.trash,
    health: {
      database: statsBundle.dbError ? "error" : "ok",
      cache: redisStatus,
      storage: isR2Configured() ? "ok" : "unconfigured",
      r2CleanupQueue: statsBundle.r2CleanupQueue,
      dualKeyEnabled: allowlist.size > 0,
      allowlistCount: allowlist.size,
      seasonal: seasonalStatus,
    },
    appSettings,
    recentRooms: ((recentRoomsRes.data ?? []) as Array<{
      id: string;
      name: string;
      visibility: string;
      expires_at: string;
      created_at: string;
    }>).map((r) => ({
      id: r.id,
      name: r.name,
      visibility: r.visibility,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    })),
    recentUsers: ((recentUsersRes.data ?? []) as Array<{
      id: string;
      display_name: string | null;
      email: string | null;
      auth_provider: string | null;
      created_at: string;
    }>).map((u) => ({
      id: u.id,
      displayName: u.display_name?.trim() || "Chưa đặt tên",
      email: u.email?.trim() || "",
      authProvider: u.auth_provider === "google" ? "google" : "email",
      createdAt: u.created_at,
    })),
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

  if (!statsBundle.dbError) {
    runInBackground(() => setCachedAdminDashboardStats(result));
  }

  return result;
}

export interface ListAdminAuditOptions {
  action?: string | null;
  targetType?: string | null;
  q?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  cursor?: string | null;
  limit?: number;
}

function buildAuditLogsQuery(adminClient: AdminClient, options: ListAdminAuditOptions) {
  let query = adminClient
    .from("admin_audit_logs")
    .select(
      "id, actor_user_id, actor_email, action, target_type, target_id, metadata, ip_address, created_at",
    );

  const actionFilter = options.action?.trim();
  if (actionFilter && actionFilter !== "all") {
    query = query.eq("action", actionFilter);
  }

  const targetTypeFilter = options.targetType?.trim();
  if (targetTypeFilter && targetTypeFilter !== "all") {
    query = query.eq("target_type", targetTypeFilter);
  }

  const token = options.q ? sanitizeSearchToken(options.q) : "";
  if (token) {
    query = query.or(`actor_email.ilike.%${token}%,target_id.ilike.%${token}%`);
  }

  if (options.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate)) {
    query = query.gte("created_at", `${options.fromDate}T00:00:00+07:00`);
  }
  if (options.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate)) {
    query = query.lte("created_at", `${options.toDate}T23:59:59.999+07:00`);
  }

  return query;
}

export async function listAdminAuditLogs(
  adminClient: AdminClient,
  options: ListAdminAuditOptions = {},
): Promise<PaginatedResult<AdminAuditLogItem>> {
  const limit = clampPageLimit(options.limit, 25, 50);
  let query = buildAuditLogsQuery(adminClient, options);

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

export async function exportAdminAuditLogs(
  adminClient: AdminClient,
  options: Omit<ListAdminAuditOptions, "cursor" | "limit"> = {},
): Promise<AdminAuditLogItem[]> {
  const query = buildAuditLogsQuery(adminClient, options);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(500);

  if (error) {
    throw new AppError("ADMIN_AUDIT_EXPORT_FAILED", "Không thể xuất nhật ký quản trị.", 500);
  }

  return ((data ?? []) as Array<Parameters<typeof mapAuditRow>[0]>).map(mapAuditRow);
}
