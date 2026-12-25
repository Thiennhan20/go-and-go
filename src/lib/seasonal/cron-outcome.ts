export type SeasonalCronOutcome = "ok" | "skipped" | "partial" | "failed";

export interface SeasonalCronCleanupSummary {
  pendingSwept: number;
  pendingQueued: number;
  queueProcessed: number;
  queueDeleted: number;
  queueFailed: number;
  queueSkipped: number;
  error?: string;
}

export interface SeasonalCronRunResult {
  skipped?: string;
  checkedCount: number;
  prepared: Array<{ eventId: string; name: string; version: number; bannerWarning: string | null }>;
  failed: Array<{ eventId: string; name: string; error: string }>;
  r2Cleanup?: SeasonalCronCleanupSummary;
}

export const INFRA_SKIP_REASONS = new Set([
  "GEMINI_NOT_CONFIGURED",
  "MIGRATION_MISSING",
  "DB_ERROR",
]);

export function classifySeasonalCronOutcome(result: {
  skipped?: string;
  prepared: Array<unknown>;
  failed: Array<unknown>;
  r2Cleanup?: { error?: string; queueFailed?: number };
}): SeasonalCronOutcome {
  if (result.skipped) {
    return INFRA_SKIP_REASONS.has(result.skipped) ? "failed" : "skipped";
  }

  const hasPrepFailures = result.failed.length > 0;
  const hasPrepSuccess = result.prepared.length > 0;
  const hasCleanupError = Boolean(result.r2Cleanup?.error);
  const hasCleanupFailures = (result.r2Cleanup?.queueFailed ?? 0) > 0;

  if (hasPrepFailures && !hasPrepSuccess) {
    return "failed";
  }
  if (hasPrepFailures || hasCleanupError || hasCleanupFailures) {
    return "partial";
  }
  return "ok";
}

