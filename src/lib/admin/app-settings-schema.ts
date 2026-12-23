export type GlobalNoticeTone = "info" | "warning" | "danger" | "success";

export interface AppSettingsDto {
  migrationReady: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  allowRegistrations: boolean;
  allowRoomCreation: boolean;
  allowPhotoUploads: boolean;
  globalNoticeEnabled: boolean;
  globalNoticeText: string;
  globalNoticeTone: GlobalNoticeTone;
  updatedAt: string | null;
}

export interface AppSettingsPatch {
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  allowRegistrations?: boolean;
  allowRoomCreation?: boolean;
  allowPhotoUploads?: boolean;
  globalNoticeEnabled?: boolean;
  globalNoticeText?: string;
  globalNoticeTone?: GlobalNoticeTone;
}

export const DEFAULT_APP_SETTINGS: AppSettingsDto = {
  migrationReady: true,
  maintenanceMode: false,
  maintenanceMessage:
    "Hệ thống đang bảo trì ngắn để nâng cấp. Vui lòng quay lại sau ít phút.",
  allowRegistrations: true,
  allowRoomCreation: true,
  allowPhotoUploads: true,
  globalNoticeEnabled: false,
  globalNoticeText: "",
  globalNoticeTone: "info",
  updatedAt: null,
};

export const VALID_NOTICE_TONES = new Set<GlobalNoticeTone>([
  "info",
  "warning",
  "danger",
  "success",
]);

export function sanitizeAppSettingsPatch(raw: Partial<AppSettingsPatch>): AppSettingsPatch {
  const out: AppSettingsPatch = {};
  if (typeof raw.maintenanceMode === "boolean") {
    out.maintenanceMode = raw.maintenanceMode;
  }
  if (typeof raw.maintenanceMessage === "string") {
    const trimmed = raw.maintenanceMessage.trim().slice(0, 320);
    out.maintenanceMessage = trimmed || DEFAULT_APP_SETTINGS.maintenanceMessage;
  }
  if (typeof raw.allowRegistrations === "boolean") {
    out.allowRegistrations = raw.allowRegistrations;
  }
  if (typeof raw.allowRoomCreation === "boolean") {
    out.allowRoomCreation = raw.allowRoomCreation;
  }
  if (typeof raw.allowPhotoUploads === "boolean") {
    out.allowPhotoUploads = raw.allowPhotoUploads;
  }
  if (typeof raw.globalNoticeEnabled === "boolean") {
    out.globalNoticeEnabled = raw.globalNoticeEnabled;
  }
  if (typeof raw.globalNoticeText === "string") {
    out.globalNoticeText = raw.globalNoticeText.trim().slice(0, 280);
  }
  if (raw.globalNoticeTone && VALID_NOTICE_TONES.has(raw.globalNoticeTone)) {
    out.globalNoticeTone = raw.globalNoticeTone;
  }
  return out;
}

