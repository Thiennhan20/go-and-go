import crypto from "node:crypto";
import { cache } from "react";
import { isCloudflareAiAvailable } from "@/lib/ai/cloudflare-ai";
import {
  generateSeasonalBannerAuto,
  generateSeasonalDesignWithGemini,
  type SeasonalChatHistoryTurn,
} from "@/lib/ai/gemini-seasonal";
import { AppError } from "@/lib/data/repository";
import { MAX_PHOTO_BYTES, sanitizeAndCompressImage } from "@/lib/domain/image-sanitizer";
import {
  getCloudflareAiImageModel,
  getCronSecret,
  getGeminiConfig,
  getSeasonalImageProvider,
  getSupabaseServiceRoleKey,
  isGeminiConfigured,
  isR2Configured,
  isSupabaseConfigured,
} from "@/lib/env";
import {
  getCachedActiveSeasonal,
  invalidateActiveSeasonalCache,
  setCachedActiveSeasonal,
} from "@/lib/redis/app-cache";
import { redisAcquireLock, redisDeleteKeys } from "@/lib/redis/client";
import {
  type ActiveSeasonalPayload,
  computeSeasonalCacheTtlSeconds,
  isCachedSeasonalPayloadFresh,
  sanitizeSeasonalConfig,
  type SeasonalEffectConfig,
  selectActiveEvent,
  selectEventsNeedingPreparation,
} from "@/lib/seasonal/schema";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import {
  buildSeasonalBannerObjectKey,
  createPresignedR2Url,
  deleteObjectsFromR2InBatches,
  uploadBufferToR2,
} from "@/lib/storage/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BANNER_URL_TTL_SECONDS = 3600;
const CRON_PREP_LOCK_KEY = "lock:seasonal:cron-prepare:v1";
const CRON_PREP_LOCK_TTL_SECONDS = 120;
const MAX_PREP_RETRIES = 3;
const MAX_EVENTS_PER_CRON_RUN = 2;

const EMPTY_ACTIVE_PAYLOAD: ActiveSeasonalPayload = {
  active: false,
  eventId: null,
  slug: null,
  name: null,
  revisionId: null,
  version: null,
  startsAt: null,
  endsAt: null,
  bannerUrl: null,
  config: null,
  isPinned: false,
  nextStartsAt: null,
};

export type SeasonalEventStatus = "scheduled" | "generating" | "ready" | "failed";
export type SeasonalRevisionSource = "cron" | "admin_generate" | "admin_chat" | "preset";

export interface SeasonalSettingsDto {
  globalEnabled: boolean;
  pinnedEventId: string | null;
  updatedAt: string | null;
}

export interface SeasonalRevisionDto {
  id: string;
  eventId: string;
  version: number;
  source: SeasonalRevisionSource;
  promptUsed: string;
  summary: string | null;
  config: SeasonalEffectConfig;
  bannerUrl: string | null;
  bannerR2Key: string | null;
  bannerPrompt: string | null;
  modelText: string | null;
  modelImage: string | null;
  createdAt: string;
}

export interface SeasonalChatMessageDto {
  id: string;
  eventId: string;
  role: "user" | "assistant";
  content: string;
  revisionId: string | null;
  createdAt: string;
}

export interface SeasonalEventDto {
  id: string;
  slug: string;
  name: string;
  occasionHint: string;
  startsAt: string;
  endsAt: string;
  leadDays: number;
  isEnabled: boolean;
  autoGenerate: boolean;
  generateBanner: boolean;
  activeRevisionId: string | null;
  status: SeasonalEventStatus;
  retryCount: number;
  lastError: string | null;
  lastPreparedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isLiveNow: boolean;
  isPinned: boolean;
}

export interface AdminSeasonalEventDetailDto {
  event: SeasonalEventDto;
  revisions: SeasonalRevisionDto[];
  messages: SeasonalChatMessageDto[];
}

export interface AdminSeasonalWorkspaceDto {
  migrationReady: boolean;
  settings: SeasonalSettingsDto;
  capabilities: {
    geminiConfigured: boolean;
    geminiProvider: string | null;
    textModel: string | null;
    imageModel: string | null;
    cloudflareAiConfigured: boolean;
    cloudflareImageModel: string;
    imageProvider: string;
    cronSecretConfigured: boolean;
    r2Configured: boolean;
  };
  activePreview: ActiveSeasonalPayload;
  events: SeasonalEventDto[];
  selectedDetail: AdminSeasonalEventDetailDto | null;
}

interface DbSeasonalEventRow {
  id: string;
  slug: string;
  name: string;
  occasion_hint: string | null;
  starts_at: string;
  ends_at: string;
  lead_days: number;
  is_enabled: boolean;
  auto_generate: boolean;
  generate_banner: boolean;
  active_revision_id: string | null;
  status: SeasonalEventStatus;
  retry_count: number;
  last_error: string | null;
  last_prepared_at: string | null;
  created_at: string;
  updated_at: string;
}

interface DbSeasonalRevisionRow {
  id: string;
  event_id: string;
  version: number;
  source: SeasonalRevisionSource;
  prompt_used: string;
  summary: string | null;
  config_json: unknown;
  banner_r2_key: string | null;
  banner_prompt: string | null;
  model_text: string | null;
  model_image: string | null;
  created_at: string;
}

interface DbSeasonalChatRow {
  id: string;
  event_id: string;
  role: "user" | "assistant";
  content: string;
  revision_id: string | null;
  created_at: string;
}

function isMissingSeasonalTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    Boolean(err.message && /seasonal_(events|settings|revisions|chat_messages)/i.test(err.message))
  );
}

function slugifyEventName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomBytes(2).toString("hex");
  return `${base || "dip-le"}-${suffix}`;
}

function mapEventRow(
  row: DbSeasonalEventRow,
  activeEventId: string | null,
  pinnedEventId: string | null,
): SeasonalEventDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    occasionHint: row.occasion_hint ?? "",
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    leadDays: row.lead_days,
    isEnabled: row.is_enabled,
    autoGenerate: row.auto_generate,
    generateBanner: row.generate_banner,
    activeRevisionId: row.active_revision_id,
    status: row.status,
    retryCount: row.retry_count,
    lastError: row.last_error,
    lastPreparedAt: row.last_prepared_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isLiveNow: Boolean(activeEventId && activeEventId === row.id),
    isPinned: Boolean(pinnedEventId && pinnedEventId === row.id),
  };
}

async function mapRevisionRow(
  row: DbSeasonalRevisionRow,
  eventName: string,
): Promise<SeasonalRevisionDto> {
  const bannerUrl = row.banner_r2_key
    ? await createPresignedR2Url(row.banner_r2_key, BANNER_URL_TTL_SECONDS)
    : null;
  return {
    id: row.id,
    eventId: row.event_id,
    version: row.version,
    source: row.source,
    promptUsed: row.prompt_used,
    summary: row.summary,
    config: sanitizeSeasonalConfig(row.config_json, eventName),
    bannerUrl: bannerUrl || null,
    bannerR2Key: row.banner_r2_key,
    bannerPrompt: row.banner_prompt,
    modelText: row.model_text,
    modelImage: row.model_image,
    createdAt: row.created_at,
  };
}

function mapChatRow(row: DbSeasonalChatRow): SeasonalChatMessageDto {
  return {
    id: row.id,
    eventId: row.event_id,
    role: row.role,
    content: row.content,
    revisionId: row.revision_id,
    createdAt: row.created_at,
  };
}

function mimeToExt(mimeType: string | null): "jpg" | "png" | "webp" {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

async function computeActiveSeasonalPayloadFromDb(
  adminClient: AdminClient,
  now: Date = new Date(),
): Promise<ActiveSeasonalPayload> {
  const [{ data: settingsRow, error: settingsErr }, { data: eventRows, error: eventsErr }] =
    await Promise.all([
      adminClient
        .from("seasonal_settings")
        .select("global_enabled, pinned_event_id")
        .eq("id", 1)
        .maybeSingle(),
      adminClient
        .from("seasonal_events")
        .select(
          "id, slug, name, is_enabled, auto_generate, active_revision_id, starts_at, ends_at, lead_days, retry_count",
        )
        .eq("is_enabled", true)
        .not("active_revision_id", "is", null),
    ]);

  if (settingsErr || eventsErr) {
    return EMPTY_ACTIVE_PAYLOAD;
  }

  const globalEnabled =
    (settingsRow as { global_enabled?: boolean } | null)?.global_enabled ?? true;
  if (!globalEnabled) {
    return EMPTY_ACTIVE_PAYLOAD;
  }

  const pinnedEventId =
    (settingsRow as { pinned_event_id?: string | null } | null)?.pinned_event_id ?? null;

  const schedulable = (
    (eventRows ?? []) as Array<{
      id: string;
      slug: string;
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
    slug: r.slug,
    name: r.name,
    isEnabled: r.is_enabled,
    autoGenerate: r.auto_generate,
    activeRevisionId: r.active_revision_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    leadDays: r.lead_days,
    retryCount: r.retry_count,
  }));

  // Nếu có ghim thử một sự kiện đang tạm tắt thì vẫn truy vấn riêng để hỗ trợ preview toàn web
  let active = selectActiveEvent(schedulable, pinnedEventId, now);
  if (!active && pinnedEventId) {
    const { data: pinnedRow } = await adminClient
      .from("seasonal_events")
      .select("id, slug, name, is_enabled, auto_generate, active_revision_id, starts_at, ends_at, lead_days, retry_count")
      .eq("id", pinnedEventId)
      .not("active_revision_id", "is", null)
      .maybeSingle();
    if (pinnedRow) {
      const p = pinnedRow as {
        id: string;
        slug: string;
        name: string;
        is_enabled: boolean;
        auto_generate: boolean;
        active_revision_id: string | null;
        starts_at: string;
        ends_at: string;
        lead_days: number;
        retry_count: number;
      };
      active = {
        id: p.id,
        slug: p.slug,
        name: p.name,
        isEnabled: p.is_enabled,
        autoGenerate: p.auto_generate,
        activeRevisionId: p.active_revision_id,
        startsAt: p.starts_at,
        endsAt: p.ends_at,
        leadDays: p.lead_days,
        retryCount: p.retry_count,
      };
    }
  }

  const nowMs = now.getTime();
  const findNextStartsAt = (): string | null => {
    let earliestMs = Number.POSITIVE_INFINITY;
    let earliestIso: string | null = null;
    for (const item of schedulable) {
      if (!item.isEnabled || !item.activeRevisionId) continue;
      const startMs = new Date(item.startsAt).getTime();
      if (Number.isFinite(startMs) && startMs > nowMs && startMs < earliestMs) {
        earliestMs = startMs;
        earliestIso = item.startsAt;
      }
    }
    return earliestIso;
  };

  if (!active || !active.activeRevisionId) {
    return {
      ...EMPTY_ACTIVE_PAYLOAD,
      nextStartsAt: findNextStartsAt(),
    };
  }

  const { data: revRow, error: revErr } = await adminClient
    .from("seasonal_revisions")
    .select("id, version, config_json, banner_r2_key")
    .eq("id", active.activeRevisionId)
    .maybeSingle();

  if (revErr || !revRow) {
    return {
      ...EMPTY_ACTIVE_PAYLOAD,
      nextStartsAt: findNextStartsAt(),
    };
  }

  const typedRev = revRow as {
    id: string;
    version: number;
    config_json: unknown;
    banner_r2_key: string | null;
  };
  const bannerUrl = typedRev.banner_r2_key
    ? await createPresignedR2Url(typedRev.banner_r2_key, BANNER_URL_TTL_SECONDS)
    : null;
  const isPinnedActive = Boolean(pinnedEventId && active.id === pinnedEventId);

  return {
    active: true,
    eventId: active.id,
    slug: active.slug,
    name: active.name,
    revisionId: typedRev.id,
    version: typedRev.version,
    startsAt: active.startsAt,
    endsAt: active.endsAt,
    bannerUrl: bannerUrl || null,
    config: sanitizeSeasonalConfig(typedRev.config_json, active.name),
    isPinned: isPinnedActive,
    nextStartsAt: null,
  };
}

export async function getActiveSeasonalSelection(
  adminClient: AdminClient,
): Promise<{ activeEventId: string | null; pinnedEventId: string | null }> {
  const [activePayload, settingsRes] = await Promise.all([
    computeActiveSeasonalPayloadFromDb(adminClient, new Date()),
    adminClient.from("seasonal_settings").select("pinned_event_id").eq("id", 1).maybeSingle(),
  ]);

  const pinnedEventId =
    (settingsRes.data as { pinned_event_id?: string | null } | null)?.pinned_event_id ?? null;

  return {
    activeEventId: activePayload.eventId,
    pinnedEventId,
  };
}

/**
 * Payload công khai đang áp dụng trên toàn web (ưu tiên Redis cache, fallback im lặng về tắt).
 */
export async function getActiveSeasonalPayload(): Promise<ActiveSeasonalPayload> {
  if (!isSupabaseConfigured() || !getSupabaseServiceRoleKey()) {
    return EMPTY_ACTIVE_PAYLOAD;
  }

  const now = new Date();
  const cached = await getCachedActiveSeasonal();
  if (cached && isCachedSeasonalPayloadFresh(cached, now)) {
    return cached;
  }

  try {
    const adminClient = createSupabaseAdminClient();
    const fresh = await computeActiveSeasonalPayloadFromDb(adminClient, now);
    const ttl = computeSeasonalCacheTtlSeconds(fresh, now);
    runInBackground(() => setCachedActiveSeasonal(fresh, ttl));
    return fresh;
  } catch {
    return EMPTY_ACTIVE_PAYLOAD;
  }
}

export const getRequestActiveSeasonalPayload = cache(getActiveSeasonalPayload);

export async function getAdminEventDetail(
  adminClient: AdminClient,
  eventId: string,
  activeEventId?: string | null,
  pinnedEventId?: string | null,
): Promise<AdminSeasonalEventDetailDto> {
  if (!UUID_RE.test(eventId)) {
    throw new AppError("INVALID_EVENT_ID", "Mã dịp lễ không hợp lệ.", 400);
  }

  const [{ data: eventRow, error: eventErr }, { data: revRows }, { data: chatRows }] =
    await Promise.all([
      adminClient.from("seasonal_events").select("*").eq("id", eventId).maybeSingle(),
      adminClient
        .from("seasonal_revisions")
        .select("*")
        .eq("event_id", eventId)
        .order("version", { ascending: false })
        .limit(20),
      adminClient
        .from("seasonal_chat_messages")
        .select("*")
        .eq("event_id", eventId)
        .order("created_at", { ascending: true })
        .limit(60),
    ]);

  if (eventErr) {
    if (isMissingSeasonalTableError(eventErr)) {
      throw new AppError(
        "MIGRATION_MISSING",
        "Chưa chạy migration 0016_seasonal_ai_studio.sql trên Supabase.",
        503,
      );
    }
    throw new AppError("SEASONAL_LOAD_FAILED", "Không thể tải thông tin dịp lễ.", 500);
  }

  if (!eventRow) {
    throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ này.", 404);
  }

  const typedEvent = eventRow as DbSeasonalEventRow;
  const revisions = await Promise.all(
    ((revRows ?? []) as DbSeasonalRevisionRow[]).map((r) => mapRevisionRow(r, typedEvent.name)),
  );

  return {
    event: mapEventRow(typedEvent, activeEventId ?? null, pinnedEventId ?? null),
    revisions,
    messages: ((chatRows ?? []) as DbSeasonalChatRow[]).map(mapChatRow),
  };
}

export async function getAdminSeasonalWorkspace(
  adminClient: AdminClient,
  selectedEventId?: string | null,
): Promise<AdminSeasonalWorkspaceDto> {
  const geminiCfg = getGeminiConfig();

  // Round 1: nạp song song trạng thái Cloudflare AI, settings và toàn bộ danh sách dịp lễ
  const [
    cloudflareAiConfigured,
    { data: settingsRow, error: settingsErr },
    { data: eventRows, error: eventsErr },
  ] = await Promise.all([
    isCloudflareAiAvailable().catch(() => false),
    adminClient
      .from("seasonal_settings")
      .select("global_enabled, pinned_event_id, updated_at")
      .eq("id", 1)
      .maybeSingle(),
    adminClient
      .from("seasonal_events")
      .select("*")
      .order("starts_at", { ascending: true }),
  ]);

  const capabilities = {
    geminiConfigured: isGeminiConfigured(),
    geminiProvider: geminiCfg?.provider ?? null,
    textModel: geminiCfg?.textModel ?? null,
    imageModel: geminiCfg?.imageModel ?? null,
    cloudflareAiConfigured,
    cloudflareImageModel: getCloudflareAiImageModel(),
    imageProvider: getSeasonalImageProvider(),
    cronSecretConfigured: Boolean(getCronSecret()),
    r2Configured: isR2Configured(),
  };

  if (isMissingSeasonalTableError(settingsErr) || isMissingSeasonalTableError(eventsErr)) {
    return {
      migrationReady: false,
      settings: { globalEnabled: false, pinnedEventId: null, updatedAt: null },
      capabilities,
      activePreview: EMPTY_ACTIVE_PAYLOAD,
      events: [],
      selectedDetail: null,
    };
  }

  const typedSettings = settingsRow as {
    global_enabled?: boolean;
    pinned_event_id?: string | null;
    updated_at?: string | null;
  } | null;

  const settings: SeasonalSettingsDto = {
    globalEnabled: typedSettings?.global_enabled ?? true,
    pinnedEventId: typedSettings?.pinned_event_id ?? null,
    updatedAt: typedSettings?.updated_at ?? null,
  };

  const now = new Date();
  const nowMs = now.getTime();
  const rawEvents = (eventRows ?? []) as DbSeasonalEventRow[];

  const schedulable = rawEvents.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    isEnabled: r.is_enabled,
    autoGenerate: r.auto_generate,
    activeRevisionId: r.active_revision_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    leadDays: r.lead_days,
    retryCount: r.retry_count,
  }));

  let activeEvent = settings.globalEnabled
    ? selectActiveEvent(schedulable, settings.pinnedEventId, now)
    : null;
  if (settings.globalEnabled && !activeEvent && settings.pinnedEventId) {
    const pinnedRow = rawEvents.find(
      (r) => r.id === settings.pinnedEventId && r.active_revision_id,
    );
    if (pinnedRow) {
      activeEvent = {
        id: pinnedRow.id,
        slug: pinnedRow.slug,
        name: pinnedRow.name,
        isEnabled: pinnedRow.is_enabled,
        autoGenerate: pinnedRow.auto_generate,
        activeRevisionId: pinnedRow.active_revision_id,
        startsAt: pinnedRow.starts_at,
        endsAt: pinnedRow.ends_at,
        leadDays: pinnedRow.lead_days,
        retryCount: pinnedRow.retry_count,
      };
    }
  }

  let nextStartsAt: string | null = null;
  if (!activeEvent || !activeEvent.activeRevisionId) {
    let earliestMs = Number.POSITIVE_INFINITY;
    for (const item of schedulable) {
      if (!item.isEnabled || !item.activeRevisionId) continue;
      const startMs = new Date(item.startsAt).getTime();
      if (Number.isFinite(startMs) && startMs > nowMs && startMs < earliestMs) {
        earliestMs = startMs;
        nextStartsAt = item.startsAt;
      }
    }
  }

  // Ưu tiên event được chọn, sau đó event đang chạy, sau đó event sắp tới gần nhất
  const defaultEventRow =
    (selectedEventId ? rawEvents.find((e) => e.id === selectedEventId) : null) ??
    (activeEvent ? rawEvents.find((e) => e.id === activeEvent!.id) : null) ??
    rawEvents.find((e) => new Date(e.ends_at).getTime() > nowMs) ??
    rawEvents[0] ??
    null;
  const defaultEventId = defaultEventRow?.id ?? null;

  const needSeparateActiveRev = Boolean(
    activeEvent &&
      activeEvent.activeRevisionId &&
      activeEvent.id !== defaultEventId,
  );

  // Round 2: nạp song song revisions/chat của event đang chọn và revision active (nếu khác event)
  const [revRes, chatRes, separateActiveRevRes] = await Promise.all([
    defaultEventId
      ? adminClient
          .from("seasonal_revisions")
          .select("*")
          .eq("event_id", defaultEventId)
          .order("version", { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] as DbSeasonalRevisionRow[] }),
    defaultEventId
      ? adminClient
          .from("seasonal_chat_messages")
          .select("*")
          .eq("event_id", defaultEventId)
          .order("created_at", { ascending: true })
          .limit(60)
      : Promise.resolve({ data: [] as DbSeasonalChatRow[] }),
    needSeparateActiveRev && activeEvent?.activeRevisionId
      ? adminClient
          .from("seasonal_revisions")
          .select("id, version, config_json, banner_r2_key")
          .eq("id", activeEvent.activeRevisionId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const rawRevisions = (revRes.data ?? []) as DbSeasonalRevisionRow[];
  const mappedRevisions = defaultEventRow
    ? await Promise.all(rawRevisions.map((r) => mapRevisionRow(r, defaultEventRow.name)))
    : [];

  let activePreview: ActiveSeasonalPayload = {
    ...EMPTY_ACTIVE_PAYLOAD,
    nextStartsAt,
  };

  if (activeEvent && activeEvent.activeRevisionId) {
    const isPinnedActive = Boolean(
      settings.pinnedEventId && activeEvent.id === settings.pinnedEventId,
    );

    if (activeEvent.id === defaultEventId) {
      const matched = mappedRevisions.find((r) => r.id === activeEvent!.activeRevisionId) ?? null;
      if (!matched) {
        const { data: fallbackRev } = await adminClient
          .from("seasonal_revisions")
          .select("id, version, config_json, banner_r2_key")
          .eq("id", activeEvent.activeRevisionId)
          .maybeSingle();
        if (fallbackRev) {
          const typedFallback = fallbackRev as {
            id: string;
            version: number;
            config_json: unknown;
            banner_r2_key: string | null;
          };
          const bannerUrl = typedFallback.banner_r2_key
            ? await createPresignedR2Url(typedFallback.banner_r2_key, BANNER_URL_TTL_SECONDS)
            : null;
          activePreview = {
            active: true,
            eventId: activeEvent.id,
            slug: activeEvent.slug,
            name: activeEvent.name,
            revisionId: typedFallback.id,
            version: typedFallback.version,
            startsAt: activeEvent.startsAt,
            endsAt: activeEvent.endsAt,
            bannerUrl: bannerUrl || null,
            config: sanitizeSeasonalConfig(typedFallback.config_json, activeEvent.name),
            isPinned: isPinnedActive,
            nextStartsAt: null,
          };
        }
      } else {
        activePreview = {
          active: true,
          eventId: activeEvent.id,
          slug: activeEvent.slug,
          name: activeEvent.name,
          revisionId: matched.id,
          version: matched.version,
          startsAt: activeEvent.startsAt,
          endsAt: activeEvent.endsAt,
          bannerUrl: matched.bannerUrl,
          config: matched.config,
          isPinned: isPinnedActive,
          nextStartsAt: null,
        };
      }
    } else if (separateActiveRevRes.data) {
      const typedRev = separateActiveRevRes.data as {
        id: string;
        version: number;
        config_json: unknown;
        banner_r2_key: string | null;
      };
      const bannerUrl = typedRev.banner_r2_key
        ? await createPresignedR2Url(typedRev.banner_r2_key, BANNER_URL_TTL_SECONDS)
        : null;
      activePreview = {
        active: true,
        eventId: activeEvent.id,
        slug: activeEvent.slug,
        name: activeEvent.name,
        revisionId: typedRev.id,
        version: typedRev.version,
        startsAt: activeEvent.startsAt,
        endsAt: activeEvent.endsAt,
        bannerUrl: bannerUrl || null,
        config: sanitizeSeasonalConfig(typedRev.config_json, activeEvent.name),
        isPinned: isPinnedActive,
        nextStartsAt: null,
      };
    }
  }

  const events = rawEvents.map((row) =>
    mapEventRow(row, activePreview.eventId, settings.pinnedEventId),
  );

  const selectedDetail: AdminSeasonalEventDetailDto | null = defaultEventRow
    ? {
        event: mapEventRow(defaultEventRow, activePreview.eventId, settings.pinnedEventId),
        revisions: mappedRevisions,
        messages: ((chatRes.data ?? []) as DbSeasonalChatRow[]).map(mapChatRow),
      }
    : null;

  return {
    migrationReady: true,
    settings,
    capabilities,
    activePreview,
    events,
    selectedDetail,
  };
}

export async function updateSeasonalSettings(
  adminClient: AdminClient,
  actor: AdminSession,
  input: {
    globalEnabled?: boolean;
    pinnedEventId?: string | null;
  },
  req?: Request,
): Promise<SeasonalSettingsDto> {
  if (input.pinnedEventId !== undefined && input.pinnedEventId !== null) {
    if (!UUID_RE.test(input.pinnedEventId)) {
      throw new AppError("INVALID_EVENT_ID", "Mã dịp lễ ghim không hợp lệ.", 400);
    }
    const { data: ev } = await adminClient
      .from("seasonal_events")
      .select("id, active_revision_id")
      .eq("id", input.pinnedEventId)
      .maybeSingle();
    if (!ev) {
      throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ để ghim.", 404);
    }
    if (!(ev as { active_revision_id?: string | null }).active_revision_id) {
      throw new AppError(
        "EVENT_NO_REVISION",
        "Dịp lễ này chưa có phiên bản hiệu ứng. Hãy bấm tạo bằng Gemini trước khi ghim.",
        400,
      );
    }
  }

  const patch: Record<string, unknown> = {
    id: 1,
    updated_by: actor.userId,
    updated_at: new Date().toISOString(),
  };
  if (input.globalEnabled !== undefined) patch.global_enabled = input.globalEnabled;
  if (input.pinnedEventId !== undefined) patch.pinned_event_id = input.pinnedEventId;

  const { data, error } = await adminClient
    .from("seasonal_settings")
    .upsert(patch)
    .select("global_enabled, pinned_event_id, updated_at")
    .single();

  if (error) {
    throw new AppError("SEASONAL_SETTINGS_FAILED", "Không thể cập nhật cài đặt mùa lễ.", 500);
  }

  await Promise.all([
    invalidateActiveSeasonalCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "seasonal.settings.update",
      targetType: "seasonal_settings",
      targetId: "1",
      metadata: {
        globalEnabled: input.globalEnabled,
        pinnedEventId: input.pinnedEventId,
      },
      req,
    }),
  ]);

  const row = data as { global_enabled: boolean; pinned_event_id: string | null; updated_at: string };
  return {
    globalEnabled: row.global_enabled,
    pinnedEventId: row.pinned_event_id,
    updatedAt: row.updated_at,
  };
}

export async function createSeasonalEvent(
  adminClient: AdminClient,
  actor: AdminSession,
  input: {
    name: string;
    occasionHint?: string;
    startsAt: string;
    endsAt: string;
    leadDays?: number;
    isEnabled?: boolean;
    autoGenerate?: boolean;
    generateBanner?: boolean;
  },
  req?: Request,
): Promise<SeasonalEventDto> {
  const startDate = new Date(input.startsAt);
  const endDate = new Date(input.endsAt);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new AppError("INVALID_DATE", "Ngày bắt đầu hoặc kết thúc không hợp lệ.", 400);
  }
  if (endDate.getTime() <= startDate.getTime()) {
    throw new AppError("INVALID_DATE_RANGE", "Ngày kết thúc phải sau ngày bắt đầu.", 400);
  }

  const slug = slugifyEventName(input.name);
  const { data, error } = await adminClient
    .from("seasonal_events")
    .insert({
      slug,
      name: input.name.trim(),
      occasion_hint: input.occasionHint?.trim() ?? "",
      starts_at: startDate.toISOString(),
      ends_at: endDate.toISOString(),
      lead_days: input.leadDays ?? 3,
      is_enabled: input.isEnabled ?? true,
      auto_generate: input.autoGenerate ?? true,
      generate_banner: input.generateBanner ?? true,
      created_by: actor.userId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError("SEASONAL_CREATE_FAILED", "Không thể tạo dịp lễ mới.", 500);
  }

  await Promise.all([
    invalidateActiveSeasonalCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "seasonal.event.create",
      targetType: "seasonal_event",
      targetId: (data as DbSeasonalEventRow).id,
      metadata: {
        name: input.name,
        startsAt: startDate.toISOString(),
        endsAt: endDate.toISOString(),
      },
      req,
    }),
  ]);

  return mapEventRow(data as DbSeasonalEventRow, null, null);
}

export async function updateSeasonalEvent(
  adminClient: AdminClient,
  actor: AdminSession,
  eventId: string,
  input: {
    name?: string;
    occasionHint?: string;
    startsAt?: string;
    endsAt?: string;
    leadDays?: number;
    isEnabled?: boolean;
    autoGenerate?: boolean;
    generateBanner?: boolean;
  },
  req?: Request,
): Promise<SeasonalEventDto> {
  if (!UUID_RE.test(eventId)) {
    throw new AppError("INVALID_EVENT_ID", "Mã dịp lễ không hợp lệ.", 400);
  }

  const { data: existing } = await adminClient
    .from("seasonal_events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (!existing) {
    throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ.", 404);
  }
  const current = existing as DbSeasonalEventRow;

  const nextStart = input.startsAt ? new Date(input.startsAt) : new Date(current.starts_at);
  const nextEnd = input.endsAt ? new Date(input.endsAt) : new Date(current.ends_at);
  if (Number.isNaN(nextStart.getTime()) || Number.isNaN(nextEnd.getTime())) {
    throw new AppError("INVALID_DATE", "Ngày không hợp lệ.", 400);
  }
  if (nextEnd.getTime() <= nextStart.getTime()) {
    throw new AppError("INVALID_DATE_RANGE", "Ngày kết thúc phải sau ngày bắt đầu.", 400);
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.occasionHint !== undefined) patch.occasion_hint = input.occasionHint.trim();
  if (input.startsAt !== undefined) patch.starts_at = nextStart.toISOString();
  if (input.endsAt !== undefined) patch.ends_at = nextEnd.toISOString();
  if (input.leadDays !== undefined) patch.lead_days = input.leadDays;
  if (input.isEnabled !== undefined) patch.is_enabled = input.isEnabled;
  if (input.autoGenerate !== undefined) patch.auto_generate = input.autoGenerate;
  if (input.generateBanner !== undefined) patch.generate_banner = input.generateBanner;

  const { data, error } = await adminClient
    .from("seasonal_events")
    .update(patch)
    .eq("id", eventId)
    .select("*")
    .single();

  if (error || !data) {
    throw new AppError("SEASONAL_UPDATE_FAILED", "Không thể cập nhật dịp lễ.", 500);
  }

  await Promise.all([
    invalidateActiveSeasonalCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "seasonal.event.update",
      targetType: "seasonal_event",
      targetId: eventId,
      metadata: {
        name: (data as DbSeasonalEventRow).name,
        isEnabled: (data as DbSeasonalEventRow).is_enabled,
        startsAt: (data as DbSeasonalEventRow).starts_at,
        endsAt: (data as DbSeasonalEventRow).ends_at,
      },
      req,
    }),
  ]);

  return mapEventRow(data as DbSeasonalEventRow, null, null);
}

export async function deleteSeasonalEvent(
  adminClient: AdminClient,
  actor: AdminSession,
  eventId: string,
  req?: Request,
): Promise<{ deletedEventId: string }> {
  if (!UUID_RE.test(eventId)) {
    throw new AppError("INVALID_EVENT_ID", "Mã dịp lễ không hợp lệ.", 400);
  }

  const [{ data: existing }, { data: revisions }] = await Promise.all([
    adminClient.from("seasonal_events").select("id, name").eq("id", eventId).maybeSingle(),
    adminClient.from("seasonal_revisions").select("banner_r2_key").eq("event_id", eventId),
  ]);

  if (!existing) {
    throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ.", 404);
  }

  const bannerKeys = ((revisions ?? []) as Array<{ banner_r2_key: string | null }>)
    .map((r) => r.banner_r2_key)
    .filter((k): k is string => Boolean(k));

  const { error } = await adminClient.from("seasonal_events").delete().eq("id", eventId);
  if (error) {
    throw new AppError("SEASONAL_DELETE_FAILED", "Không thể xóa dịp lễ.", 500);
  }

  if (bannerKeys.length > 0) {
    runInBackground(() => deleteObjectsFromR2InBatches(bannerKeys, 10));
  }

  await Promise.all([
    invalidateActiveSeasonalCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "seasonal.event.delete",
      targetType: "seasonal_event",
      targetId: eventId,
      metadata: {
        name: (existing as { name: string }).name,
        deletedBannerCount: bannerKeys.length,
      },
      req,
    }),
  ]);

  return { deletedEventId: eventId };
}

function shouldRegenerateBanner(
  mode: "initial" | "refine",
  eventGenerateBanner: boolean,
  explicitRegenerateBanner?: boolean,
  userInstruction?: string,
): boolean {
  if (explicitRegenerateBanner === true) return true;
  if (explicitRegenerateBanner === false) return false;
  if (mode === "initial") return eventGenerateBanner;
  return Boolean(
    userInstruction && /(banner|ảnh|hình nền|ảnh bìa|minh họa|vẽ lại)/i.test(userInstruction),
  );
}

export async function generateSeasonalRevision(
  adminClient: AdminClient,
  params: {
    eventId: string;
    source: "cron" | "admin_generate" | "admin_chat";
    mode: "initial" | "refine";
    userInstruction?: string;
    regenerateBanner?: boolean;
    actor?: AdminSession | null;
    req?: Request;
  },
): Promise<{
  revision: SeasonalRevisionDto;
  bannerWarning: string | null;
  detail: AdminSeasonalEventDetailDto;
}> {
  if (!UUID_RE.test(params.eventId)) {
    throw new AppError("INVALID_EVENT_ID", "Mã dịp lễ không hợp lệ.", 400);
  }

  const { data: eventRow, error: eventErr } = await adminClient
    .from("seasonal_events")
    .select("*")
    .eq("id", params.eventId)
    .maybeSingle();

  if (eventErr || !eventRow) {
    throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ.", 404);
  }
  const event = eventRow as DbSeasonalEventRow;

  const [{ data: latestRevRows }, { data: recentChatRows }] = await Promise.all([
    adminClient
      .from("seasonal_revisions")
      .select("*")
      .eq("event_id", event.id)
      .order("version", { ascending: false })
      .limit(1),
    adminClient
      .from("seasonal_chat_messages")
      .select("role, content")
      .eq("event_id", event.id)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const latestRev = ((latestRevRows ?? []) as DbSeasonalRevisionRow[])[0] ?? null;
  let currentRev: DbSeasonalRevisionRow | null = latestRev;
  if (event.active_revision_id && (!latestRev || latestRev.id !== event.active_revision_id)) {
    const { data: activeRevRow } = await adminClient
      .from("seasonal_revisions")
      .select("*")
      .eq("id", event.active_revision_id)
      .maybeSingle();
    if (activeRevRow) currentRev = activeRevRow as DbSeasonalRevisionRow;
  }

  const nextVersion = (latestRev?.version ?? 0) + 1;
  const chatHistory: SeasonalChatHistoryTurn[] = (
    (recentChatRows ?? []) as Array<{ role: "user" | "assistant"; content: string }>
  )
    .reverse()
    .map((m) => ({ role: m.role, content: m.content }));

  // Đánh dấu đang xử lý
  await adminClient
    .from("seasonal_events")
    .update({ status: "generating", last_error: null, updated_at: new Date().toISOString() })
    .eq("id", event.id);

  let uploadedBannerKey: string | null = null;
  let revisionSaved = false;

  try {
    const effectiveMode =
      params.mode === "refine" && currentRev ? "refine" : "initial";

    const design = await generateSeasonalDesignWithGemini({
      mode: effectiveMode,
      eventName: event.name,
      occasionHint: event.occasion_hint ?? "",
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      currentConfig: currentRev
        ? sanitizeSeasonalConfig(currentRev.config_json, event.name)
        : null,
      chatHistory,
      userInstruction: params.userInstruction,
    });

    const revisionId = crypto.randomUUID();
    let bannerR2Key: string | null = currentRev?.banner_r2_key ?? null;
    let bannerPrompt: string | null = currentRev?.banner_prompt ?? design.bannerPrompt;
    let modelImage: string | null = currentRev?.model_image ?? null;
    let bannerWarning: string | null = null;

    const wantBanner = shouldRegenerateBanner(
      effectiveMode,
      event.generate_banner,
      params.regenerateBanner,
      params.userInstruction,
    );

    if (wantBanner && isR2Configured()) {
      const bannerRes = await generateSeasonalBannerAuto(design.bannerPrompt);
      if (bannerRes.buffer) {
        const key = buildSeasonalBannerObjectKey(
          event.id,
          revisionId,
          mimeToExt(bannerRes.mimeType),
        );
        await uploadBufferToR2(key, bannerRes.buffer, bannerRes.mimeType || "image/jpeg");
        uploadedBannerKey = key;
        bannerR2Key = key;
        bannerPrompt = design.bannerPrompt;
        modelImage = bannerRes.modelUsed;
      } else {
        bannerWarning = bannerRes.warning;
      }
    } else if (wantBanner && !isR2Configured()) {
      bannerWarning = "Chưa cấu hình Cloudflare R2 nên bỏ qua lưu ảnh banner AI.";
    }

    const { data: insertedRev, error: revInsertErr } = await adminClient
      .from("seasonal_revisions")
      .insert({
        id: revisionId,
        event_id: event.id,
        version: nextVersion,
        source: params.source,
        prompt_used: design.promptUsed,
        summary: design.summary,
        config_json: design.config,
        banner_r2_key: bannerR2Key,
        banner_prompt: bannerPrompt,
        model_text: design.modelUsed,
        model_image: modelImage,
        created_by: params.actor?.userId ?? null,
      })
      .select("*")
      .single();

    if (revInsertErr || !insertedRev) {
      if (uploadedBannerKey) {
        await deleteObjectsFromR2InBatches([uploadedBannerKey], 1).catch(() => {});
        uploadedBannerKey = null;
      }
      throw new AppError("SEASONAL_REVISION_SAVE_FAILED", "Không thể lưu phiên bản hiệu ứng.", 500);
    }
    revisionSaved = true;

    await adminClient
      .from("seasonal_events")
      .update({
        active_revision_id: revisionId,
        status: "ready",
        retry_count: 0,
        last_error: null,
        last_prepared_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", event.id);

    // Lưu lịch sử hội thoại cho luồng Chat Admin
    if (params.source === "admin_chat" && params.userInstruction?.trim()) {
      const assistantMessage = bannerWarning
        ? `${design.summary} (Lưu ý ảnh banner: ${bannerWarning})`
        : design.summary;
      await adminClient.from("seasonal_chat_messages").insert([
        {
          event_id: event.id,
          role: "user",
          content: params.userInstruction.trim(),
          created_by: params.actor?.userId ?? null,
        },
        {
          event_id: event.id,
          role: "assistant",
          content: assistantMessage,
          revision_id: revisionId,
          created_by: null,
        },
      ]);
    }

    await invalidateActiveSeasonalCache();

    if (params.actor) {
      await recordAdminAuditLog(adminClient, {
        actorUserId: params.actor.userId,
        actorEmail: params.actor.email,
        action:
          params.source === "admin_chat" ? "seasonal.chat.refine" : "seasonal.event.generate",
        targetType: "seasonal_event",
        targetId: event.id,
        metadata: {
          name: event.name,
          version: nextVersion,
          modelText: design.modelUsed,
          modelImage,
          regeneratedBanner: wantBanner && !bannerWarning,
          instruction: params.userInstruction?.slice(0, 160) ?? null,
        },
        req: params.req,
      });
    }

    const activePreview = await computeActiveSeasonalPayloadFromDb(adminClient, new Date());
    const { data: settingsRow } = await adminClient
      .from("seasonal_settings")
      .select("pinned_event_id")
      .eq("id", 1)
      .maybeSingle();
    const pinnedEventId =
      (settingsRow as { pinned_event_id?: string | null } | null)?.pinned_event_id ?? null;

    const [revision, detail] = await Promise.all([
      mapRevisionRow(insertedRev as DbSeasonalRevisionRow, event.name),
      getAdminEventDetail(adminClient, event.id, activePreview.eventId, pinnedEventId),
    ]);

    return { revision, bannerWarning, detail };
  } catch (err) {
    if (uploadedBannerKey && !revisionSaved) {
      await deleteObjectsFromR2InBatches([uploadedBannerKey], 1).catch(() => {});
    }
    const message = err instanceof Error ? err.message : String(err);
    await adminClient
      .from("seasonal_events")
      .update({
        status: event.active_revision_id ? "ready" : "failed",
        retry_count: params.source === "cron" ? event.retry_count + 1 : event.retry_count,
        last_error: message.slice(0, 300),
        updated_at: new Date().toISOString(),
      })
      .eq("id", event.id);
    throw err;
  }
}

export async function activateSeasonalRevision(
  adminClient: AdminClient,
  actor: AdminSession,
  eventId: string,
  revisionId: string,
  req?: Request,
): Promise<AdminSeasonalEventDetailDto> {
  if (!UUID_RE.test(eventId) || !UUID_RE.test(revisionId)) {
    throw new AppError("INVALID_ID", "Mã dịp lễ hoặc phiên bản không hợp lệ.", 400);
  }

  const { data: rev } = await adminClient
    .from("seasonal_revisions")
    .select("id, version")
    .eq("id", revisionId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!rev) {
    throw new AppError("REVISION_NOT_FOUND", "Không tìm thấy phiên bản hiệu ứng.", 404);
  }

  const { error } = await adminClient
    .from("seasonal_events")
    .update({
      active_revision_id: revisionId,
      status: "ready",
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", eventId);

  if (error) {
    throw new AppError("SEASONAL_ACTIVATE_FAILED", "Không thể kích hoạt phiên bản.", 500);
  }

  await Promise.all([
    invalidateActiveSeasonalCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "seasonal.revision.activate",
      targetType: "seasonal_event",
      targetId: eventId,
      metadata: {
        revisionId,
        version: (rev as { version: number }).version,
      },
      req,
    }),
  ]);

  const activePreview = await computeActiveSeasonalPayloadFromDb(adminClient, new Date());
  const { data: settingsRow } = await adminClient
    .from("seasonal_settings")
    .select("pinned_event_id")
    .eq("id", 1)
    .maybeSingle();
  const pinnedEventId =
    (settingsRow as { pinned_event_id?: string | null } | null)?.pinned_event_id ?? null;

  return getAdminEventDetail(adminClient, eventId, activePreview.eventId, pinnedEventId);
}

export async function deleteSeasonalRevision(
  adminClient: AdminClient,
  actor: AdminSession,
  eventId: string,
  revisionId: string,
  req?: Request,
): Promise<AdminSeasonalEventDetailDto> {
  if (!UUID_RE.test(eventId) || !UUID_RE.test(revisionId)) {
    throw new AppError("INVALID_ID", "Mã dịp lễ hoặc phiên bản không hợp lệ.", 400);
  }

  const [{ data: eventRow }, { data: revRow }] = await Promise.all([
    adminClient
      .from("seasonal_events")
      .select("id, active_revision_id")
      .eq("id", eventId)
      .maybeSingle(),
    adminClient
      .from("seasonal_revisions")
      .select("id, version, banner_r2_key")
      .eq("id", revisionId)
      .eq("event_id", eventId)
      .maybeSingle(),
  ]);

  if (!eventRow) {
    throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ.", 404);
  }
  if (!revRow) {
    throw new AppError("REVISION_NOT_FOUND", "Không tìm thấy phiên bản hiệu ứng.", 404);
  }

  if ((eventRow as { active_revision_id?: string | null }).active_revision_id === revisionId) {
    throw new AppError(
      "CANNOT_DELETE_ACTIVE_REVISION",
      "Không thể xóa phiên bản đang được chọn. Hãy khôi phục sang phiên bản khác trước.",
      400,
    );
  }

  const bannerKey = (revRow as { banner_r2_key?: string | null }).banner_r2_key ?? null;
  const { error } = await adminClient
    .from("seasonal_revisions")
    .delete()
    .eq("id", revisionId)
    .eq("event_id", eventId);

  if (error) {
    throw new AppError("SEASONAL_REVISION_DELETE_FAILED", "Không thể xóa phiên bản hiệu ứng.", 500);
  }

  if (bannerKey) {
    const { count } = await adminClient
      .from("seasonal_revisions")
      .select("id", { count: "exact", head: true })
      .eq("banner_r2_key", bannerKey);
    if ((count ?? 0) === 0) {
      runInBackground(() => deleteObjectsFromR2InBatches([bannerKey], 1).catch(() => {}));
    }
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "seasonal.revision.delete",
    targetType: "seasonal_event",
    targetId: eventId,
    metadata: {
      revisionId,
      version: (revRow as { version: number }).version,
      bannerRemoved: Boolean(bannerKey),
    },
    req,
  });

  const activePreview = await computeActiveSeasonalPayloadFromDb(adminClient, new Date());
  const { data: settingsRow } = await adminClient
    .from("seasonal_settings")
    .select("pinned_event_id")
    .eq("id", 1)
    .maybeSingle();
  const pinnedEventId =
    (settingsRow as { pinned_event_id?: string | null } | null)?.pinned_event_id ?? null;

  return getAdminEventDetail(adminClient, eventId, activePreview.eventId, pinnedEventId);
}

export async function uploadManualSeasonalBanner(
  adminClient: AdminClient,
  actor: AdminSession,
  eventId: string,
  fileBuffer: Buffer,
  req?: Request,
): Promise<{ revision: SeasonalRevisionDto; detail: AdminSeasonalEventDetailDto }> {
  if (!UUID_RE.test(eventId)) {
    throw new AppError("INVALID_EVENT_ID", "Mã dịp lễ không hợp lệ.", 400);
  }
  if (!isR2Configured()) {
    throw new AppError("R2_NOT_CONFIGURED", "Chưa cấu hình Cloudflare R2 để lưu ảnh banner.", 503);
  }
  if (fileBuffer.byteLength === 0 || fileBuffer.byteLength > MAX_PHOTO_BYTES) {
    throw new AppError("INVALID_IMAGE", "Ảnh banner phải có dung lượng tối đa 5 MB.", 400);
  }

  const { data: eventRow, error: eventErr } = await adminClient
    .from("seasonal_events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();
  if (eventErr || !eventRow) {
    throw new AppError("EVENT_NOT_FOUND", "Không tìm thấy dịp lễ.", 404);
  }
  const event = eventRow as DbSeasonalEventRow;

  const sanitized = await sanitizeAndCompressImage(fileBuffer);

  const { data: latestRevRows } = await adminClient
    .from("seasonal_revisions")
    .select("*")
    .eq("event_id", eventId)
    .order("version", { ascending: false })
    .limit(1);

  const latestRev = ((latestRevRows ?? []) as DbSeasonalRevisionRow[])[0] ?? null;
  let baseRev: DbSeasonalRevisionRow | null = latestRev;
  if (event.active_revision_id && (!latestRev || latestRev.id !== event.active_revision_id)) {
    const { data: activeRevRow } = await adminClient
      .from("seasonal_revisions")
      .select("*")
      .eq("id", event.active_revision_id)
      .maybeSingle();
    if (activeRevRow) baseRev = activeRevRow as DbSeasonalRevisionRow;
  }

  const nextVersion = (latestRev?.version ?? 0) + 1;
  const revisionId = crypto.randomUUID();
  const key = buildSeasonalBannerObjectKey(eventId, revisionId, mimeToExt(sanitized.mimeType));
  await uploadBufferToR2(key, sanitized.buffer, sanitized.mimeType);

  const config = baseRev
    ? sanitizeSeasonalConfig(baseRev.config_json, event.name)
    : sanitizeSeasonalConfig({}, event.name);

  const { data: insertedRev, error: insertErr } = await adminClient
    .from("seasonal_revisions")
    .insert({
      id: revisionId,
      event_id: eventId,
      version: nextVersion,
      source: "preset",
      prompt_used: baseRev?.prompt_used || "Admin uploaded custom banner image",
      summary: "Admin tải ảnh banner thủ công",
      config_json: config,
      banner_r2_key: key,
      banner_prompt: baseRev?.banner_prompt ?? null,
      model_text: baseRev?.model_text ?? null,
      model_image: "manual_upload",
      created_by: actor.userId,
    })
    .select("*")
    .single();

  if (insertErr || !insertedRev) {
    await deleteObjectsFromR2InBatches([key], 1);
    throw new AppError("SEASONAL_REVISION_SAVE_FAILED", "Không thể lưu ảnh banner.", 500);
  }

  await adminClient
    .from("seasonal_events")
    .update({
      active_revision_id: revisionId,
      status: "ready",
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", eventId);

  await Promise.all([
    invalidateActiveSeasonalCache(),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "seasonal.banner.upload",
      targetType: "seasonal_event",
      targetId: eventId,
      metadata: {
        name: event.name,
        version: nextVersion,
        sizeBytes: sanitized.sizeBytes,
        mimeType: sanitized.mimeType,
      },
      req,
    }),
  ]);

  const activePreview = await computeActiveSeasonalPayloadFromDb(adminClient, new Date());
  const { data: settingsRow } = await adminClient
    .from("seasonal_settings")
    .select("pinned_event_id")
    .eq("id", 1)
    .maybeSingle();
  const pinnedEventId =
    (settingsRow as { pinned_event_id?: string | null } | null)?.pinned_event_id ?? null;

  const [revision, detail] = await Promise.all([
    mapRevisionRow(insertedRev as DbSeasonalRevisionRow, event.name),
    getAdminEventDetail(adminClient, eventId, activePreview.eventId, pinnedEventId),
  ]);

  return { revision, detail };
}

export async function runScheduledSeasonalPreparation(params?: {
  actor?: AdminSession | null;
  req?: Request;
}): Promise<{
  skipped?: string;
  checkedCount: number;
  prepared: Array<{ eventId: string; name: string; version: number; bannerWarning: string | null }>;
  failed: Array<{ eventId: string; name: string; error: string }>;
}> {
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

  const adminClient = params?.actor?.adminClient ?? createSupabaseAdminClient();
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
        skipped: isMissingSeasonalTableError(error) ? "MIGRATION_MISSING" : "DB_ERROR",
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
        const res = await generateSeasonalRevision(adminClient, {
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
        },
        req: params.req,
      });
    }

    await invalidateActiveSeasonalCache();
    return { checkedCount: candidates.length, prepared, failed };
  } finally {
    await redisDeleteKeys(CRON_PREP_LOCK_KEY);
  }
}
