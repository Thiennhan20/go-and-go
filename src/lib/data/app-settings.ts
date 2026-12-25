import { cache } from "react";
import {
  type AppSettingsDto,
  type AppSettingsPatch,
  DEFAULT_APP_SETTINGS,
  type GlobalNoticeTone,
  sanitizeAppSettingsPatch,
  VALID_NOTICE_TONES,
} from "@/lib/admin/app-settings-schema";
import { AppError } from "@/lib/data/repository";
import { getSupabaseServiceRoleKey, isSupabaseConfigured } from "@/lib/env";
import {
  getCachedAppSettings,
  invalidateAdminDashboardCache,
  invalidateAppSettingsCache,
  setCachedAppSettings,
} from "@/lib/redis/app-cache";
import {
  type AdminSession,
  getVerifiedAdminSession,
  recordAdminAuditLog,
} from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export {
  type AppSettingsDto,
  type AppSettingsPatch,
  DEFAULT_APP_SETTINGS,
  type GlobalNoticeTone,
  sanitizeAppSettingsPatch,
};

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

export function isMissingAppSettingsTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    Boolean(err.message && /app_settings/i.test(err.message))
  );
}

function mapAppSettingsRow(row: {
  maintenance_mode?: boolean | null;
  maintenance_message?: string | null;
  allow_registrations?: boolean | null;
  allow_room_creation?: boolean | null;
  allow_photo_uploads?: boolean | null;
  global_notice_enabled?: boolean | null;
  global_notice_text?: string | null;
  global_notice_tone?: string | null;
  updated_at?: string | null;
}): AppSettingsDto {
  const rawTone = row.global_notice_tone as GlobalNoticeTone | undefined;
  return {
    migrationReady: true,
    maintenanceMode: Boolean(row.maintenance_mode),
    maintenanceMessage:
      row.maintenance_message?.trim() || DEFAULT_APP_SETTINGS.maintenanceMessage,
    allowRegistrations: row.allow_registrations !== false,
    allowRoomCreation: row.allow_room_creation !== false,
    allowPhotoUploads: row.allow_photo_uploads !== false,
    globalNoticeEnabled: Boolean(row.global_notice_enabled),
    globalNoticeText: row.global_notice_text ?? "",
    globalNoticeTone: rawTone && VALID_NOTICE_TONES.has(rawTone) ? rawTone : "info",
    updatedAt: row.updated_at ?? null,
  };
}

export async function getAppSettings(adminClient?: AdminClient): Promise<AppSettingsDto> {
  if (!isSupabaseConfigured() || !getSupabaseServiceRoleKey()) {
    return { ...DEFAULT_APP_SETTINGS, migrationReady: false };
  }

  if (!adminClient) {
    const cached = await getCachedAppSettings<AppSettingsDto>();
    if (cached && typeof cached.maintenanceMode === "boolean") {
      return cached;
    }
  }

  try {
    const client = adminClient ?? createSupabaseAdminClient();
    const { data, error } = await client
      .from("app_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      if (isMissingAppSettingsTableError(error)) {
        return { ...DEFAULT_APP_SETTINGS, migrationReady: false };
      }
      return DEFAULT_APP_SETTINGS;
    }

    const mapped = data ? mapAppSettingsRow(data) : DEFAULT_APP_SETTINGS;
    runInBackground(() => setCachedAppSettings(mapped));
    return mapped;
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export const getRequestAppSettings = cache(() => getAppSettings());

export async function getMaintenanceGateState(): Promise<{
  blocked: boolean;
  isAdminBypass: boolean;
  settings: AppSettingsDto;
}> {
  const settings = await getRequestAppSettings();
  if (!settings.maintenanceMode) {
    return { blocked: false, isAdminBypass: false, settings };
  }
  const admin = await getVerifiedAdminSession();
  if (admin) {
    return { blocked: false, isAdminBypass: true, settings };
  }
  return { blocked: true, isAdminBypass: false, settings };
}

export async function updateAppSettings(
  adminClient: AdminClient,
  actor: AdminSession,
  rawPatch: AppSettingsPatch,
  req?: Request,
): Promise<AppSettingsDto> {
  const clean = sanitizeAppSettingsPatch(rawPatch);
  const dbPatch: Record<string, unknown> = {
    id: 1,
    updated_by: actor.userId,
    updated_at: new Date().toISOString(),
  };

  if (clean.maintenanceMode !== undefined) dbPatch.maintenance_mode = clean.maintenanceMode;
  if (clean.maintenanceMessage !== undefined)
    dbPatch.maintenance_message = clean.maintenanceMessage;
  if (clean.allowRegistrations !== undefined)
    dbPatch.allow_registrations = clean.allowRegistrations;
  if (clean.allowRoomCreation !== undefined)
    dbPatch.allow_room_creation = clean.allowRoomCreation;
  if (clean.allowPhotoUploads !== undefined)
    dbPatch.allow_photo_uploads = clean.allowPhotoUploads;
  if (clean.globalNoticeEnabled !== undefined)
    dbPatch.global_notice_enabled = clean.globalNoticeEnabled;
  if (clean.globalNoticeText !== undefined) dbPatch.global_notice_text = clean.globalNoticeText;
  if (clean.globalNoticeTone !== undefined) dbPatch.global_notice_tone = clean.globalNoticeTone;

  const { data, error } = await adminClient
    .from("app_settings")
    .upsert(dbPatch)
    .select("*")
    .single();

  if (error) {
    if (isMissingAppSettingsTableError(error)) {
      throw new AppError(
        "MIGRATION_MISSING",
        "Chưa chạy migration 0017_admin_full_control_and_system_settings.sql trên Supabase.",
        503,
      );
    }
    throw new AppError("APP_SETTINGS_UPDATE_FAILED", "Không thể lưu cấu hình hệ thống.", 500);
  }

  const mapped = mapAppSettingsRow(data);
  await Promise.all([
    invalidateAppSettingsCache(),
    invalidateAdminDashboardCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "system.settings.update",
      targetType: "app_settings",
      targetId: "1",
      metadata: clean as Record<string, unknown>,
      req,
    }),
  ]);

  return mapped;
}

export async function assertRegistrationsAllowed(): Promise<void> {
  const settings = await getRequestAppSettings();
  if (settings.maintenanceMode) {
    throw new AppError("MAINTENANCE_MODE", settings.maintenanceMessage, 503);
  }
  if (!settings.allowRegistrations) {
    throw new AppError(
      "FEATURE_DISABLED",
      "Hệ thống đang tạm khóa đăng ký tài khoản mới. Vui lòng quay lại sau.",
      503,
    );
  }
}

export async function assertRoomCreationAllowed(isAdmin: boolean = false): Promise<void> {
  if (isAdmin) return;
  const settings = await getRequestAppSettings();
  if (settings.maintenanceMode) {
    throw new AppError("MAINTENANCE_MODE", settings.maintenanceMessage, 503);
  }
  if (!settings.allowRoomCreation) {
    throw new AppError(
      "FEATURE_DISABLED",
      "Hệ thống đang tạm khóa tạo phòng mới. Vui lòng quay lại sau.",
      503,
    );
  }
}

export async function assertPhotoUploadsAllowed(isAdmin: boolean = false): Promise<void> {
  if (isAdmin) return;
  const settings = await getRequestAppSettings();
  if (settings.maintenanceMode) {
    throw new AppError("MAINTENANCE_MODE", settings.maintenanceMessage, 503);
  }
  if (!settings.allowPhotoUploads) {
    throw new AppError(
      "FEATURE_DISABLED",
      "Hệ thống đang tạm khóa tải ảnh mới. Vui lòng quay lại sau.",
      503,
    );
  }
}
