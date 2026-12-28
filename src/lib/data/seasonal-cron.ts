import { isGeminiConfigured } from "@/lib/env";
import { invalidateActiveSeasonalCache } from "@/lib/redis/app-cache";
import { redisAcquireLock, redisDeleteKeys } from "@/lib/redis/client";
import {
  classifySeasonalCronOutcome,
  type SeasonalCronCleanupSummary,
  type SeasonalCronOutcome,
  type SeasonalCronRunResult,
} from "@/lib/seasonal/cron-outcome";
import { selectEventsNeedingPreparation } from "@/lib/seasonal/schema";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import {
  processR2CleanupQueue,
  sweepExpiredPendingPhotoUploads,
} from "@/lib/storage/r2-cleanup-queue";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export {
  classifySeasonalCronOutcome,
  type SeasonalCronCleanupSummary,
  type SeasonalCronOutcome,
  type SeasonalCronRunResult,
};

const CRON_PREP_LOCK_KEY = "lock:seasonal:cron-prepare:v1";
const CRON_PREP_LOCK_TTL_SECONDS = 120;
const MAX_PREP_RETRIES = 3;
const MAX_EVENTS_PER_CRON_RUN = 2;

export interface SeasonalCronDeps {
  generateRevision: (
    adminClient: ReturnType<typeof createSupabaseAdminClient>,
    params: {
      eventId: string;
      source: "cron" | "admin_generate";
      mode: "initial";
      actor: AdminSession | null;
      req?: Request;
    },
  ) => Promise<{ revision: { version: number }; bannerWarning: string | null }>;
  isMissingSeasonalTableError: (err: { code?: string; message?: string } | null) => boolean;
}

export async function runScheduledSeasonalPreparationWithDeps(
  deps: SeasonalCronDeps,
  params?: {
    actor?: AdminSession | null;
    req?: Request;
  },
): Promise<SeasonalCronRunResult> {
  const adminClient = params?.actor?.adminClient ?? createSupabaseAdminClient();

  let r2Cleanup: SeasonalCronCleanupSummary | undefined;
  const runCleanup = async (): Promise<SeasonalCronCleanupSummary> => {
    try {
      const pending = await sweepExpiredPendingPhotoUploads(adminClient, 100);
      const queue = await processR2CleanupQueue(adminClient, {
        batchSize: 50,
        maxDurationMs: 15_000,
      });
      const cleanupError =
        (pending.skippedReason && pending.skippedReason !== "MIGRATION_MISSING"
          ? pending.skippedReason
          : undefined) ??
        (queue.status === "failed" && queue.reason ? queue.reason : undefined);
      return {
        pendingSwept: pending.swept,
        pendingQueued: pending.queuedKeys,
        queueProcessed: queue.claimed,
        queueDeleted: queue.completed,
        queueFailed: queue.failed,
        queueSkipped: queue.skippedReferenced,
        queueExhausted: queue.exhaustedCount,
        ...(cleanupError ? { error: cleanupError.slice(0, 200) } : {}),
      };
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 200);
      console.error("[CRON_R2_CLEANUP_ERROR]", err);
      return {
        pendingSwept: 0,
        pendingQueued: 0,
        queueProcessed: 0,
        queueDeleted: 0,
        queueFailed: 0,
        queueSkipped: 0,
        error: msg,
      };
    }
  };

  if (!isGeminiConfigured()) {
    return {
      skipped: "GEMINI_NOT_CONFIGURED",
      checkedCount: 0,
      prepared: [],
      failed: [],
    };
  }

  const locked = await redisAcquireLock(CRON_PREP_LOCK_KEY, CRON_PREP_LOCK_TTL_SECONDS);
  if (!locked) {
    return {
      skipped: "LOCK_BUSY",
      checkedCount: 0,
      prepared: [],
      failed: [],
    };
  }

  try {
    const { data: eventRows, error } = await adminClient
      .from("seasonal_events")
      .select(
        "id, name, is_enabled, auto_generate, active_revision_id, starts_at, ends_at, lead_days, retry_count",
      )
      .eq("is_enabled", true)
      .eq("auto_generate", true)
      .is("active_revision_id", null)
      .order("starts_at", { ascending: true });

    if (error) {
      return {
        skipped: deps.isMissingSeasonalTableError(error) ? "MIGRATION_MISSING" : "DB_ERROR",
        checkedCount: 0,
        prepared: [],
        failed: [],
      };
    }

    const candidates = (
      (eventRows ?? []) as Array<{
        id: string;
        name: string;
        is_enabled: boolean;
        auto_generate: boolean;
        active_revision_id: string | null;
        starts_at: string;
        ends_at: string;
        lead_days: number;
        retry_count: number;
      }>
    ).map((r) => ({
      id: r.id,
      name: r.name,
      isEnabled: r.is_enabled,
      autoGenerate: r.auto_generate,
      activeRevisionId: r.active_revision_id,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      leadDays: r.lead_days,
      retryCount: r.retry_count,
    }));

    const due = selectEventsNeedingPreparation(candidates, new Date(), MAX_PREP_RETRIES).slice(
      0,
      MAX_EVENTS_PER_CRON_RUN,
    );

    const prepared: Array<{
      eventId: string;
      name: string;
      version: number;
      bannerWarning: string | null;
    }> = [];
    const failed: Array<{ eventId: string; name: string; error: string }> = [];

    for (const ev of due) {
      try {
        const res = await deps.generateRevision(adminClient, {
          eventId: ev.id,
          source: params?.actor ? "admin_generate" : "cron",
          mode: "initial",
          actor: params?.actor ?? null,
          req: params?.req,
        });
        prepared.push({
          eventId: ev.id,
          name: ev.name,
          version: res.revision.version,
          bannerWarning: res.bannerWarning,
        });
      } catch (err) {
        failed.push({
          eventId: ev.id,
          name: ev.name,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        });
      }
    }

    // Luôn dọn upload dang dở và hàng đợi xóa R2 trong mỗi lượt cron
    r2Cleanup = await runCleanup();

    if (params?.actor) {
      await recordAdminAuditLog(adminClient, {
        actorUserId: params.actor.userId,
        actorEmail: params.actor.email,
        action: "seasonal.prepare.run",
        targetType: "seasonal_events",
        metadata: {
          checkedCount: candidates.length,
          dueCount: due.length,
          preparedCount: prepared.length,
          failedCount: failed.length,
          r2Cleanup,
        },
        req: params.req,
      });
    }

    await invalidateActiveSeasonalCache();
    return { checkedCount: candidates.length, prepared, failed, r2Cleanup };
  } finally {
    await redisDeleteKeys(CRON_PREP_LOCK_KEY);
  }
}
