// Module thuần (không runtime relative import) để `node --test` import trực tiếp không lỗi ESM.
export const REPORT_REASONS = [
  "inappropriate",
  "spam",
  "harassment",
  "copyright",
  "other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export type ReportTargetType = "photo" | "comment";

export type ReportStatus = "open" | "resolved" | "dismissed";

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  inappropriate: "Nội dung nhạy cảm hoặc không phù hợp",
  spam: "Spam hoặc quảng cáo rác",
  harassment: "Quấy rối, công kích hoặc xúc phạm",
  copyright: "Vi phạm bản quyền hoặc riêng tư",
  other: "Lý do khác",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: "Chờ xử lý",
  resolved: "Đã xử lý",
  dismissed: "Đã bỏ qua",
};

export const MAX_REPORT_DETAILS_LENGTH = 300;

export function normalizeReportDetails(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_REPORT_DETAILS_LENGTH);
}

