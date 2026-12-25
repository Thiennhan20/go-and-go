import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteObjectsFromR2WithResult } from "./r2";
import {
  collectPaginatedQuery,
  computeRetryDelayMs,
  type EnqueueR2CleanupResult,
  enqueueR2CleanupKeysWithDeps,
  findStillReferencedR2Keys,
  type ProcessR2CleanupResult,
  processR2CleanupQueueWithDeps,
  type R2CleanupQueueStatus,
  sweepExpiredPendingPhotoUploadsWithDeps,
} from "./r2-cleanup-core";

export {
  collectPaginatedQuery,
  computeRetryDelayMs,
  type EnqueueR2CleanupResult,
  findStillReferencedR2Keys,
  type ProcessR2CleanupResult,
  type R2CleanupQueueStatus,
};

export function enqueueR2CleanupKeys(
  adminClient: SupabaseClient,
  objectKeys: Iterable<string>,
  reason: string = "hard_delete",
): Promise<EnqueueR2CleanupResult> {
  return enqueueR2CleanupKeysWithDeps(
    adminClient,
    objectKeys,
    deleteObjectsFromR2WithResult,
    reason,
  );
}

export function processR2CleanupQueue(
  adminClient: SupabaseClient,
  options?: { batchSize?: number; maxDurationMs?: number },
): Promise<ProcessR2CleanupResult> {
  return processR2CleanupQueueWithDeps(adminClient, deleteObjectsFromR2WithResult, options);
}

export function sweepExpiredPendingPhotoUploads(
  adminClient: SupabaseClient,
  limit: number = 50,
): Promise<{ swept: number; queuedKeys: number; skippedReason?: string }> {
  return sweepExpiredPendingPhotoUploadsWithDeps(
    adminClient,
    deleteObjectsFromR2WithResult,
    limit,
  );
}
