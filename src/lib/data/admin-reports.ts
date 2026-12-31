import { AppError } from "@/lib/data/repository";
import { POST_PHOTO_URL_TTL } from "@/lib/data/supabase/mappers";
import { isVideoMime, type MediaKind } from "@/lib/domain/media";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
} from "@/lib/domain/pagination";
import {
  normalizeReportDetails,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
} from "@/lib/domain/reports";
import type { PaginatedResult } from "@/lib/domain/types";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import { createPresignedR2Url } from "@/lib/storage/r2";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  softDeleteAdminComments,
  softDeleteAdminPhotos,
} from "./admin-moderation";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdminReportStatusFilter = ReportStatus | "all";

export interface AdminContentReportItem {
  id: string;
  groupId: string;
  groupName: string;
  targetType: ReportTargetType;
  targetId: string;
  reporterId: string;
  reporterName: string;
  reporterEmail: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  targetDeleted: boolean;
  targetMissing: boolean;
  targetAuthorName: string | null;
  targetCaptionOrContent: string | null;
  targetMediaType: MediaKind | null;
  targetSignedUrl: string | null;
  targetThumbnailUrl: string | null;
}

export interface AdminReportsPageResult extends PaginatedResult<AdminContentReportItem> {
  openCount: number;
  migrationMissing?: boolean;
}

function isMissingReportsTableError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /content_reports/i.test(error.message || "")
  );
}

export async function listAdminContentReports(
  adminClient: AdminClient,
  options: {
    status?: AdminReportStatusFilter;
    targetType?: ReportTargetType | "all";
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<AdminReportsPageResult> {
  const limit = clampPageLimit(options.limit, 24, 48);
  const status: AdminReportStatusFilter = options.status ?? "open";
  const targetType = options.targetType ?? "all";

  let query = adminClient
    .from("content_reports")
    .select(
      "id, group_id, target_type, target_id, reporter_id, reason, details, status, reviewed_by, reviewed_at, resolution_note, created_at",
    );

  if (status !== "all") {
    query = query.eq("status", status);
  }
  if (targetType === "photo" || targetType === "comment") {
    query = query.eq("target_type", targetType);
  }
  const cursor = decodeTimeIdCursor(options.cursor);
  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const [listRes, openCountRes] = await Promise.all([
    query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1),
    adminClient
      .from("content_reports")
      .select("id", { count: "exact", head: true })
      .eq("status", "open"),
  ]);

  if (listRes.error) {
    if (isMissingReportsTableError(listRes.error)) {
      return {
        items: [],
        nextCursor: null,
        hasMore: false,
        openCount: 0,
        migrationMissing: true,
      };
    }
    throw new AppError("ADMIN_REPORTS_LOAD_FAILED", "Không thể tải danh sách báo cáo vi phạm.", 500);
  }

  const rawRows = (listRes.data ?? []) as Array<{
    id: string;
    group_id: string;
    target_type: ReportTargetType;
    target_id: string;
    reporter_id: string;
    reason: ReportReason;
    details: string | null;
    status: ReportStatus;
    reviewed_by: string | null;
    reviewed_at: string | null;
    resolution_note: string | null;
    created_at: string;
  }>;

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;
  const openCount = openCountRes.error ? 0 : (openCountRes.count ?? 0);

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false, openCount };
  }

  const groupIds = Array.from(new Set(pageRows.map((r) => r.group_id)));
  const photoIds = pageRows.filter((r) => r.target_type === "photo").map((r) => r.target_id);
  const commentIds = pageRows.filter((r) => r.target_type === "comment").map((r) => r.target_id);

  const [groupsRes, photosRes, commentsRes] = await Promise.all([
    adminClient.from("groups").select("id, name").in("id", groupIds),
    photoIds.length > 0
      ? adminClient
          .from("lunch_photos")
          .select("id, uploaded_by, caption, mime_type, storage_path, thumbnail_storage_path, deleted_at")
          .in("id", photoIds)
      : Promise.resolve({ data: [] }),
    commentIds.length > 0
      ? adminClient
          .from("room_comments")
          .select("id, user_id, content, deleted_at")
          .in("id", commentIds)
      : Promise.resolve({ data: [] }),
  ]);

  const photoRows = (photosRes.data ?? []) as Array<{
    id: string;
    uploaded_by: string;
    caption: string | null;
    mime_type: string;
    storage_path: string;
    thumbnail_storage_path: string | null;
    deleted_at: string | null;
  }>;
  const commentRows = (commentsRes.data ?? []) as Array<{
    id: string;
    user_id: string;
    content: string;
    deleted_at: string | null;
  }>;

  const userIds = Array.from(
    new Set(
      [
        ...pageRows.map((r) => r.reporter_id),
        ...pageRows.map((r) => r.reviewed_by ?? ""),
        ...photoRows.map((p) => p.uploaded_by),
        ...commentRows.map((c) => c.user_id),
      ].filter(Boolean),
    ),
  );

  const [profilesRes, signedPhotos] = await Promise.all([
    userIds.length > 0
      ? adminClient.from("profiles").select("id, display_name, email").in("id", userIds)
      : Promise.resolve({ data: [] }),
    Promise.all(
      photoRows.map(async (p) => {
        const mediaType: MediaKind = isVideoMime(p.mime_type) ? "video" : "image";
        const [signedUrl, thumbUrl] = await Promise.all([
          createPresignedR2Url(p.storage_path, POST_PHOTO_URL_TTL).catch(() => ""),
          p.thumbnail_storage_path
            ? createPresignedR2Url(p.thumbnail_storage_path, POST_PHOTO_URL_TTL).catch(() => "")
            : Promise.resolve(""),
        ]);
        return {
          id: p.id,
          mediaType,
          signedUrl,
          thumbnailUrl: mediaType === "video" ? thumbUrl : thumbUrl || signedUrl,
        };
      }),
    ),
  ]);

  const groupMap = new Map(
    ((groupsRes.data ?? []) as Array<{ id: string; name: string }>).map((g) => [g.id, g.name]),
  );
  const profileMap = new Map(
    ((profilesRes.data ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>).map(
      (u) => [u.id, u],
    ),
  );
  const photoMap = new Map(photoRows.map((p) => [p.id, p]));
  const commentMap = new Map(commentRows.map((c) => [c.id, c]));
  const signedMap = new Map(signedPhotos.map((s) => [s.id, s]));

  const items: AdminContentReportItem[] = pageRows.map((r) => {
    const reporter = profileMap.get(r.reporter_id);
    const reviewer = r.reviewed_by ? profileMap.get(r.reviewed_by) : null;

    let targetDeleted = false;
    let targetMissing = false;
    let targetAuthorName: string | null = null;
    let targetCaptionOrContent: string | null = null;
    let targetMediaType: MediaKind | null = null;
    let targetSignedUrl: string | null = null;
    let targetThumbnailUrl: string | null = null;

    if (r.target_type === "photo") {
      const p = photoMap.get(r.target_id);
      if (!p) {
        targetMissing = true;
      } else {
        targetDeleted = Boolean(p.deleted_at);
        targetAuthorName = profileMap.get(p.uploaded_by)?.display_name?.trim() || "Thành viên";
        targetCaptionOrContent = p.caption;
        const signed = signedMap.get(p.id);
        targetMediaType = signed?.mediaType ?? (isVideoMime(p.mime_type) ? "video" : "image");
        targetSignedUrl = signed?.signedUrl || null;
        targetThumbnailUrl = signed?.thumbnailUrl || null;
      }
    } else {
      const c = commentMap.get(r.target_id);
      if (!c) {
        targetMissing = true;
      } else {
        targetDeleted = Boolean(c.deleted_at);
        targetAuthorName = profileMap.get(c.user_id)?.display_name?.trim() || "Thành viên";
        targetCaptionOrContent = c.content;
      }
    }

    return {
      id: r.id,
      groupId: r.group_id,
      groupName: groupMap.get(r.group_id) || "Phòng đã xóa vĩnh viễn",
      targetType: r.target_type,
      targetId: r.target_id,
      reporterId: r.reporter_id,
      reporterName: reporter?.display_name?.trim() || "Thành viên",
      reporterEmail: reporter?.email?.trim() || "",
      reason: r.reason,
      details: r.details,
      status: r.status,
      reviewedBy: r.reviewed_by,
      reviewedByName: reviewer?.display_name?.trim() || reviewer?.email?.trim() || null,
      reviewedAt: r.reviewed_at,
      resolutionNote: r.resolution_note,
      createdAt: r.created_at,
      targetDeleted,
      targetMissing,
      targetAuthorName,
      targetCaptionOrContent,
      targetMediaType,
      targetSignedUrl,
      targetThumbnailUrl,
    };
  });

  return { items, nextCursor, hasMore, openCount };
}

export async function reviewAdminContentReport(
  adminClient: AdminClient,
  actor: AdminSession,
  input: {
    reportId: string;
    action: "dismiss" | "resolve" | "resolve_and_delete";
    resolutionNote?: string | null;
  },
  req?: Request,
): Promise<{ status: ReportStatus; deletedTarget: boolean; updatedCount: number }> {
  if (!UUID_RE.test(input.reportId)) {
    throw new AppError("INVALID_REPORT_ID", "Mã báo cáo không hợp lệ.", 400);
  }

  const { data: reportRow, error: findErr } = await adminClient
    .from("content_reports")
    .select("id, group_id, target_type, target_id, status")
    .eq("id", input.reportId)
    .maybeSingle();

  if (findErr) {
    if (isMissingReportsTableError(findErr)) {
      throw new AppError("MIGRATION_0024_REQUIRED", "Chưa chạy migration 0024 trên Supabase.", 409);
    }
    throw new AppError("ADMIN_REPORT_LOAD_FAILED", "Không thể đọc thông tin báo cáo.", 500);
  }
  if (!reportRow) {
    throw new AppError("REPORT_NOT_FOUND", "Không tìm thấy báo cáo này.", 404);
  }

  const typed = reportRow as {
    id: string;
    group_id: string;
    target_type: ReportTargetType;
    target_id: string;
    status: ReportStatus;
  };

  let deletedTarget = false;
  if (input.action === "resolve_and_delete") {
    if (typed.target_type === "photo") {
      const del = await softDeleteAdminPhotos(adminClient, actor, [typed.target_id], req);
      deletedTarget = del.deletedCount > 0;
    } else {
      const del = await softDeleteAdminComments(adminClient, actor, [typed.target_id], req);
      deletedTarget = del.deletedCount > 0;
    }
  }

  const nextStatus: ReportStatus = input.action === "dismiss" ? "dismissed" : "resolved";
  const note = normalizeReportDetails(input.resolutionNote);
  const nowIso = new Date().toISOString();

  // Nếu gỡ nội dung thì tự động đóng toàn bộ báo cáo đang mở cùng đối tượng
  const updateQuery =
    input.action === "resolve_and_delete"
      ? adminClient
          .from("content_reports")
          .update({
            status: nextStatus,
            reviewed_by: actor.userId,
            reviewed_at: nowIso,
            resolution_note: note,
          })
          .eq("target_type", typed.target_type)
          .eq("target_id", typed.target_id)
          .eq("status", "open")
          .select("id")
      : adminClient
          .from("content_reports")
          .update({
            status: nextStatus,
            reviewed_by: actor.userId,
            reviewed_at: nowIso,
            resolution_note: note,
          })
          .eq("id", typed.id)
          .select("id");

  const { data: updatedRows, error: updErr } = await updateQuery;
  if (updErr) {
    throw new AppError("ADMIN_REPORT_UPDATE_FAILED", "Không thể cập nhật trạng thái báo cáo.", 500);
  }

  const updatedCount = Array.isArray(updatedRows) ? updatedRows.length : 0;
  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action:
      input.action === "dismiss"
        ? "report.dismiss"
        : input.action === "resolve_and_delete"
          ? "report.resolve_and_delete"
          : "report.resolve",
    targetType: "content_report",
    targetId: typed.id,
    metadata: {
      groupId: typed.group_id,
      reportedTargetType: typed.target_type,
      reportedTargetId: typed.target_id,
      deletedTarget,
      updatedCount,
    },
    req,
  });

  return { status: nextStatus, deletedTarget, updatedCount };
}
