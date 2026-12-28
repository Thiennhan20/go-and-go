import type { SupabaseClient } from "@supabase/supabase-js";

export type R2CleanupQueueStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "exhausted";

export interface R2BatchDeleteResult {
  succeeded: string[];
  failed: Array<{ key: string; error: string }>;
}

export type R2DeleteBatchFn = (
  keys: string[],
  concurrency?: number,
) => Promise<R2BatchDeleteResult>;

export interface EnqueueR2CleanupResult {
  queuedCount: number;
  skippedCount: number;
  mode: "queue" | "direct_fallback";
  failedCount: number;
}

export interface ProcessR2CleanupResult {
  status: "ok" | "partial" | "failed" | "skipped";
  claimed: number;
  completed: number;
  skippedReferenced: number;
  failed: number;
  remainingEstimate: number;
  exhaustedCount: number;
  reason?: string;
}

const DEFAULT_MAX_ATTEMPTS = 6;
const STALE_PROCESSING_MS = 5 * 60_000;
const BASE_BACKOFF_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 24 * 60 * 60_000;
const PAGE_SIZE = 500;

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|schema cache/i.test(error.message ?? "")
  );
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42883" ||
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message ?? "")
  );
}

export function computeRetryDelayMs(attempts: number): number {
  const exp = Math.max(0, Math.min(8, Math.floor(attempts) - 1));
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exp));
}

export async function collectPaginatedQuery<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message?: string; code?: string } | null }>,
  pageSize: number = PAGE_SIZE,
): Promise<T[]> {
  const safeSize = Math.max(50, Math.min(1000, Math.floor(pageSize)));
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + safeSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      throw new Error(error.message || `Query paginated page ${from}-${to} failed`);
    }
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < safeSize) {
      break;
    }
    from += safeSize;
  }

  return all;
}

export async function findStillReferencedR2Keys(
  adminClient: SupabaseClient,
  objectKeys: Iterable<string>,
): Promise<Set<string>> {
  const unique = Array.from(new Set(Array.from(objectKeys).filter(Boolean)));
  const referenced = new Set<string>();
  if (unique.length === 0) return referenced;

  const postKeys = unique.filter((k) => k.startsWith("posts/"));
  const thumbKeys = unique.filter((k) => k.startsWith("thumbs/"));
  const coverKeys = unique.filter((k) => k.startsWith("covers/"));
  const avatarKeys = unique.filter((k) => k.startsWith("avatars/"));
  const seasonalKeys = unique.filter((k) => k.startsWith("seasonal/"));

  const chunkedCheck = async (keys: string[], checker: (slice: string[]) => Promise<string[]>) => {
    for (let i = 0; i < keys.length; i += 100) {
      const slice = keys.slice(i, i + 100);
      const found = await checker(slice);
      for (const f of found) referenced.add(f);
    }
  };

  if (postKeys.length > 0) {
    await chunkedCheck(postKeys, async (slice) => {
      const { data, error } = await adminClient
        .from("lunch_photos")
        .select("storage_path")
        .in("storage_path", slice);
      if (error) throw new Error(error.message || "Failed checking post references");
      return ((data ?? []) as Array<{ storage_path?: string | null }>)
        .map((r) => r.storage_path ?? "")
        .filter(Boolean);
    });
  }

  if (thumbKeys.length > 0) {
    await chunkedCheck(thumbKeys, async (slice) => {
      const { data, error } = await adminClient
        .from("lunch_photos")
        .select("thumbnail_storage_path")
        .in("thumbnail_storage_path", slice);
      if (error) throw new Error(error.message || "Failed checking thumb references");
      return ((data ?? []) as Array<{ thumbnail_storage_path?: string | null }>)
        .map((r) => r.thumbnail_storage_path ?? "")
        .filter(Boolean);
    });
  }

  if (coverKeys.length > 0) {
    await chunkedCheck(coverKeys, async (slice) => {
      const { data, error } = await adminClient
        .from("groups")
        .select("cover_storage_path")
        .in("cover_storage_path", slice);
      if (error) throw new Error(error.message || "Failed checking cover references");
      return ((data ?? []) as Array<{ cover_storage_path?: string | null }>)
        .map((r) => r.cover_storage_path ?? "")
        .filter(Boolean);
    });
  }

  if (avatarKeys.length > 0) {
    await chunkedCheck(avatarKeys, async (slice) => {
      const [activeRes, defaultRes] = await Promise.all([
        adminClient.from("profiles").select("avatar_key").in("avatar_key", slice),
        adminClient.from("profiles").select("default_avatar_key").in("default_avatar_key", slice),
      ]);
      if (activeRes.error) {
        throw new Error(activeRes.error.message || "Failed checking avatar_key");
      }
      if (defaultRes.error) {
        throw new Error(defaultRes.error.message || "Failed checking default_avatar_key");
      }
      return [
        ...((activeRes.data ?? []) as Array<{ avatar_key?: string | null }>).map(
          (r) => r.avatar_key ?? "",
        ),
        ...((defaultRes.data ?? []) as Array<{ default_avatar_key?: string | null }>).map(
          (r) => r.default_avatar_key ?? "",
        ),
      ].filter(Boolean);
    });
  }

  if (seasonalKeys.length > 0) {
    await chunkedCheck(seasonalKeys, async (slice) => {
      const { data, error } = await adminClient
        .from("seasonal_revisions")
        .select("banner_r2_key")
        .in("banner_r2_key", slice);
      if (error && !isMissingTableError(error)) {
        throw new Error(error.message || "Failed checking seasonal banner references");
      }
      return ((data ?? []) as Array<{ banner_r2_key?: string | null }>)
        .map((r) => r.banner_r2_key ?? "")
        .filter(Boolean);
    });
  }

  return referenced;
}

export async function enqueueR2CleanupKeysWithDeps(
  adminClient: SupabaseClient,
  objectKeys: Iterable<string>,
  deleteObjectsFn: R2DeleteBatchFn,
  reason: string = "hard_delete",
): Promise<EnqueueR2CleanupResult> {
  const unique = Array.from(new Set(Array.from(objectKeys).filter(Boolean)));
  if (unique.length === 0) {
    return { queuedCount: 0, skippedCount: 0, mode: "queue", failedCount: 0 };
  }

  const nowIso = new Date().toISOString();
  let queuedCount = 0;

  for (let i = 0; i < unique.length; i += 200) {
    const slice = unique.slice(i, i + 200);
    const rows = slice.map((objectKey) => ({
      object_key: objectKey,
      reason,
      status: "queued" as R2CleanupQueueStatus,
      next_retry_at: nowIso,
      updated_at: nowIso,
    }));

    const { error } = await adminClient
      .from("r2_cleanup_queue")
      .upsert(rows, { onConflict: "object_key", ignoreDuplicates: false });

    if (error) {
      if (isMissingTableError(error)) {
        try {
          const referenced = await findStillReferencedR2Keys(adminClient, unique);
          const safeToDelete = unique.filter((k) => !referenced.has(k));
          const res = await deleteObjectsFn(safeToDelete, 10);
          return {
            queuedCount: res.succeeded.length,
            skippedCount: referenced.size,
            mode: "direct_fallback",
            failedCount: res.failed.length,
          };
        } catch (fallbackErr) {
          console.error("[R2_CLEANUP_FALLBACK_ERROR]", fallbackErr);
          return {
            queuedCount: 0,
            skippedCount: 0,
            mode: "direct_fallback",
            failedCount: unique.length,
          };
        }
      }
      console.error("[R2_CLEANUP_ENQUEUE_ERROR]", { reason, count: slice.length, error });
      throw new Error(error.message || "Không thể ghi hàng đợi dọn file R2.");
    }
    queuedCount += slice.length;
  }

  return { queuedCount, skippedCount: 0, mode: "queue", failedCount: 0 };
}

interface QueueRow {
  id: string;
  object_key: string;
  attempts: number;
  max_attempts: number;
  status: R2CleanupQueueStatus;
}

export async function processR2CleanupQueueWithDeps(
  adminClient: SupabaseClient,
  deleteObjectsFn: R2DeleteBatchFn,
  options?: { batchSize?: number; maxDurationMs?: number },
): Promise<ProcessR2CleanupResult> {
  const batchSize = Math.max(1, Math.min(100, Math.floor(options?.batchSize ?? 40)));
  const maxDurationMs = Math.max(2_000, Math.min(50_000, Math.floor(options?.maxDurationMs ?? 20_000)));
  const startedAt = Date.now();
  const nowIso = new Date().toISOString();
  const staleMinutes = Math.max(1, Math.round(STALE_PROCESSING_MS / 60_000));
  const staleIso = new Date(Date.now() - STALE_PROCESSING_MS).toISOString();

  const readQueueCounts = async (): Promise<{
    remainingEstimate: number;
    exhaustedCount: number;
  }> => {
    const countsRpc =
      typeof adminClient.rpc === "function"
        ? await adminClient.rpc("rpc_r2_cleanup_queue_counts")
        : { data: null, error: { code: "PGRST202", message: "rpc unavailable" } };
    if (!countsRpc.error && countsRpc.data) {
      const row = (Array.isArray(countsRpc.data) ? countsRpc.data[0] : countsRpc.data) as
        | { retryable_count?: number | string; exhausted_count?: number | string }
        | undefined;
      return {
        remainingEstimate: Math.max(0, Number(row?.retryable_count ?? 0) || 0),
        exhaustedCount: Math.max(0, Number(row?.exhausted_count ?? 0) || 0),
      };
    }

    const fallbackRows = await adminClient
      .from("r2_cleanup_queue")
      .select("status, attempts, max_attempts")
      .in("status", ["queued", "failed", "exhausted"])
      .limit(1000);
    if (fallbackRows.error) {
      return { remainingEstimate: 0, exhaustedCount: 0 };
    }
    let remainingEstimate = 0;
    let exhaustedCount = 0;
    for (const r of (fallbackRows.data ?? []) as Array<{
      status?: string;
      attempts?: number;
      max_attempts?: number;
    }>) {
      const maxA = r.max_attempts ?? DEFAULT_MAX_ATTEMPTS;
      if (r.status === "exhausted" || (r.attempts ?? 0) >= maxA) {
        exhaustedCount += 1;
      } else {
        remainingEstimate += 1;
      }
    }
    return { remainingEstimate, exhaustedCount };
  };

  let claimedRows: QueueRow[] = [];
  const claimRpcRes =
    typeof adminClient.rpc === "function"
      ? await adminClient.rpc("rpc_claim_r2_cleanup_jobs", {
          p_batch_size: batchSize,
          p_stale_minutes: staleMinutes,
        })
      : { data: null, error: { code: "PGRST202", message: "rpc unavailable" } };

  if (!claimRpcRes.error) {
    claimedRows = (claimRpcRes.data ?? []) as QueueRow[];
  } else if (isMissingRpcError(claimRpcRes.error)) {
    // Fallback trước khi áp dụng migration 0022: quét nhiều trang để tránh job exhausted làm kẹt batch
    const recoverRes = await adminClient
      .from("r2_cleanup_queue")
      .update({ status: "failed", next_retry_at: nowIso, updated_at: nowIso })
      .eq("status", "processing")
      .lt("updated_at", staleIso);

    if (recoverRes.error && isMissingTableError(recoverRes.error)) {
      return {
        status: "skipped",
        claimed: 0,
        completed: 0,
        skippedReferenced: 0,
        failed: 0,
        remainingEstimate: 0,
        exhaustedCount: 0,
        reason: "MIGRATION_MISSING",
      };
    }

    const eligibleRows: QueueRow[] = [];
    const staleExhaustedIds: string[] = [];
    const scanPageSize = 100;
    let from = 0;
    let scanError: { message?: string; code?: string } | null = null;

    while (eligibleRows.length < batchSize && from < 2000) {
      const { data: scanData, error: dueErr } = await adminClient
        .from("r2_cleanup_queue")
        .select("id, object_key, attempts, max_attempts, status")
        .in("status", ["queued", "failed"])
        .lte("next_retry_at", nowIso)
        .order("next_retry_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + scanPageSize - 1);

      if (dueErr) {
        scanError = dueErr;
        break;
      }
      const rows = (scanData ?? []) as QueueRow[];
      for (const r of rows) {
        if ((r.attempts ?? 0) >= (r.max_attempts ?? DEFAULT_MAX_ATTEMPTS)) {
          staleExhaustedIds.push(r.id);
        } else if (eligibleRows.length < batchSize) {
          eligibleRows.push(r);
        }
      }
      if (rows.length < scanPageSize) {
        break;
      }
      from += scanPageSize;
    }

    if (scanError) {
      if (isMissingTableError(scanError)) {
        return {
          status: "skipped",
          claimed: 0,
          completed: 0,
          skippedReferenced: 0,
          failed: 0,
          remainingEstimate: 0,
          exhaustedCount: 0,
          reason: "MIGRATION_MISSING",
        };
      }
      console.error("[R2_CLEANUP_FETCH_DUE_ERROR]", scanError);
      return {
        status: "failed",
        claimed: 0,
        completed: 0,
        skippedReferenced: 0,
        failed: 0,
        remainingEstimate: 0,
        exhaustedCount: 0,
        reason: scanError.message,
      };
    }

    if (staleExhaustedIds.length > 0) {
      await adminClient
        .from("r2_cleanup_queue")
        .update({ status: "exhausted", updated_at: nowIso })
        .in("id", staleExhaustedIds)
        .then(undefined, () => {});
    }

    if (eligibleRows.length > 0) {
      const { data: claimedData, error: claimErr } = await adminClient
        .from("r2_cleanup_queue")
        .update({ status: "processing", updated_at: nowIso })
        .in(
          "id",
          eligibleRows.map((r) => r.id),
        )
        .in("status", ["queued", "failed"])
        .select("id, object_key, attempts, max_attempts, status");

      if (claimErr) {
        console.error("[R2_CLEANUP_CLAIM_ERROR]", claimErr);
        return {
          status: "failed",
          claimed: 0,
          completed: 0,
          skippedReferenced: 0,
          failed: 0,
          remainingEstimate: eligibleRows.length,
          exhaustedCount: staleExhaustedIds.length,
          reason: claimErr.message,
        };
      }
      claimedRows = (claimedData ?? []) as QueueRow[];
    }
  } else {
    console.error("[R2_CLEANUP_CLAIM_RPC_ERROR]", claimRpcRes.error);
    return {
      status: "failed",
      claimed: 0,
      completed: 0,
      skippedReferenced: 0,
      failed: 0,
      remainingEstimate: 0,
      exhaustedCount: 0,
      reason: claimRpcRes.error.message,
    };
  }

  if (claimedRows.length === 0) {
    const counts = await readQueueCounts();
    return {
      status: counts.exhaustedCount > 0 ? "partial" : "ok",
      claimed: 0,
      completed: 0,
      skippedReferenced: 0,
      failed: 0,
      remainingEstimate: counts.remainingEstimate,
      exhaustedCount: counts.exhaustedCount,
    };
  }

  let referenced: Set<string>;
  try {
    referenced = await findStillReferencedR2Keys(
      adminClient,
      claimedRows.map((r) => r.object_key),
    );
  } catch (refErr) {
    const errMsg = refErr instanceof Error ? refErr.message : String(refErr);
    console.error("[R2_CLEANUP_REF_CHECK_ERROR]", errMsg);
    await adminClient
      .from("r2_cleanup_queue")
      .update({
        status: "failed",
        last_error: `ref_check_failed: ${errMsg.slice(0, 300)}`,
        next_retry_at: new Date(Date.now() + BASE_BACKOFF_MS).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .in(
        "id",
        claimedRows.map((r) => r.id),
      );
    const counts = await readQueueCounts();
    return {
      status: "failed",
      claimed: claimedRows.length,
      completed: 0,
      skippedReferenced: 0,
      failed: claimedRows.length,
      remainingEstimate: counts.remainingEstimate || claimedRows.length,
      exhaustedCount: counts.exhaustedCount,
      reason: errMsg,
    };
  }

  let completed = 0;
  let skippedReferenced = 0;
  let failed = 0;

  const skippedRows = claimedRows.filter((r) => referenced.has(r.object_key));
  const deleteRows = claimedRows.filter((r) => !referenced.has(r.object_key));

  if (skippedRows.length > 0) {
    const finishIso = new Date().toISOString();
    await adminClient
      .from("r2_cleanup_queue")
      .update({
        status: "completed",
        last_error: "skipped_still_referenced",
        processed_at: finishIso,
        updated_at: finishIso,
      })
      .in(
        "id",
        skippedRows.map((r) => r.id),
      );
    skippedReferenced = skippedRows.length;
  }

  const rowByKey = new Map(deleteRows.map((r) => [r.object_key, r]));
  for (let i = 0; i < deleteRows.length; i += 10) {
    if (Date.now() - startedAt > maxDurationMs) {
      const remaining = deleteRows.slice(i);
      const releaseIso = new Date().toISOString();
      await adminClient
        .from("r2_cleanup_queue")
        .update({ status: "queued", next_retry_at: releaseIso, updated_at: releaseIso })
        .in(
          "id",
          remaining.map((r) => r.id),
        );
      break;
    }

    const slice = deleteRows.slice(i, i + 10);
    const result = await deleteObjectsFn(
      slice.map((r) => r.object_key),
      10,
    );
    const finishIso = new Date().toISOString();

    if (result.succeeded.length > 0) {
      const succeededIds = result.succeeded
        .map((k) => rowByKey.get(k)?.id)
        .filter((v): v is string => Boolean(v));
      await adminClient
        .from("r2_cleanup_queue")
        .update({
          status: "completed",
          last_error: null,
          processed_at: finishIso,
          updated_at: finishIso,
        })
        .in("id", succeededIds);
      completed += succeededIds.length;
    }

    for (const item of result.failed) {
      const row = rowByKey.get(item.key);
      if (!row) continue;
      const nextAttempts = (row.attempts ?? 0) + 1;
      const maxAttempts = row.max_attempts ?? DEFAULT_MAX_ATTEMPTS;
      const isExhausted = nextAttempts >= maxAttempts;
      const retryAt = new Date(Date.now() + computeRetryDelayMs(nextAttempts)).toISOString();
      await adminClient
        .from("r2_cleanup_queue")
        .update({
          status: isExhausted ? "exhausted" : "failed",
          attempts: nextAttempts,
          last_error: item.error.slice(0, 400),
          next_retry_at: retryAt,
          updated_at: finishIso,
        })
        .eq("id", row.id);
      failed += 1;
    }
  }

  const counts = await readQueueCounts();

  const status: ProcessR2CleanupResult["status"] =
    failed > 0 && completed + skippedReferenced > 0
      ? "partial"
      : failed > 0
        ? "failed"
        : counts.exhaustedCount > 0
          ? "partial"
          : "ok";

  return {
    status,
    claimed: claimedRows.length,
    completed,
    skippedReferenced,
    failed,
    remainingEstimate: counts.remainingEstimate,
    exhaustedCount: counts.exhaustedCount,
  };
}

export async function sweepExpiredPendingPhotoUploadsWithDeps(
  adminClient: SupabaseClient,
  deleteObjectsFn: R2DeleteBatchFn,
  limit: number = 50,
): Promise<{ swept: number; queuedKeys: number; skippedReason?: string }> {
  const nowIso = new Date().toISOString();
  const { data, error } = await adminClient
    .from("pending_photo_uploads")
    .select("photo_id, object_key, thumb_key")
    .eq("status", "pending")
    .lt("expires_at", nowIso)
    .order("expires_at", { ascending: true })
    .limit(Math.max(1, Math.min(200, Math.floor(limit))));

  if (error) {
    if (isMissingTableError(error)) {
      return { swept: 0, queuedKeys: 0, skippedReason: "MIGRATION_MISSING" };
    }
    console.error("[SWEEP_PENDING_UPLOADS_ERROR]", error);
    return { swept: 0, queuedKeys: 0, skippedReason: error.message };
  }

  const rows = (data ?? []) as Array<{
    photo_id: string;
    object_key: string;
    thumb_key: string | null;
  }>;
  if (rows.length === 0) return { swept: 0, queuedKeys: 0 };

  const photoIds = rows.map((r) => r.photo_id);
  const { data: existingPhotos, error: existingErr } = await adminClient
    .from("lunch_photos")
    .select("id")
    .in("id", photoIds);

  if (existingErr) {
    console.error("[SWEEP_PENDING_CHECK_EXISTING_ERROR]", existingErr);
    return { swept: 0, queuedKeys: 0, skippedReason: existingErr.message };
  }

  const existingIds = new Set(((existingPhotos ?? []) as Array<{ id: string }>).map((r) => r.id));

  const committedIds = rows.filter((r) => existingIds.has(r.photo_id)).map((r) => r.photo_id);
  const orphanRows = rows.filter((r) => !existingIds.has(r.photo_id));

  if (committedIds.length > 0) {
    await adminClient
      .from("pending_photo_uploads")
      .update({ status: "committed", committed_at: nowIso })
      .in("photo_id", committedIds);
  }

  let queuedKeys = 0;
  if (orphanRows.length > 0) {
    const keys: string[] = [];
    for (const r of orphanRows) {
      if (r.object_key) keys.push(r.object_key);
      if (r.thumb_key) keys.push(r.thumb_key);
    }
    const enq = await enqueueR2CleanupKeysWithDeps(
      adminClient,
      keys,
      deleteObjectsFn,
      "expired_pending_upload",
    );
    queuedKeys = enq.queuedCount;

    await adminClient
      .from("pending_photo_uploads")
      .update({ status: "expired" })
      .in(
        "photo_id",
        orphanRows.map((r) => r.photo_id),
      );
  }

  return { swept: orphanRows.length, queuedKeys };
}

