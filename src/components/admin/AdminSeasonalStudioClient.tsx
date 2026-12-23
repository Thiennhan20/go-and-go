"use client";

import {
  AlertTriangle,
  LoaderCircle,
  Pin,
  PinOff,
  Plus,
  Power,
  RefreshCw,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type {
  AdminSeasonalEventDetailDto,
  AdminSeasonalWorkspaceDto,
  SeasonalEventDto,
} from "@/lib/data/seasonal";
import { SeasonalPreviewStage } from "./SeasonalPreviewStage";
import { SeasonalChatPanel } from "./seasonal/SeasonalChatPanel";
import { SeasonalEventModals } from "./seasonal/SeasonalEventModals";
import { SeasonalEventSidebar } from "./seasonal/SeasonalEventSidebar";
import { SeasonalScheduleAndRevisions } from "./seasonal/SeasonalScheduleAndRevisions";
import {
  dateInputToVnIso,
  EventStatusBadge,
  getDefaultUpcomingDates,
  notifySeasonalUpdated,
  type SeasonalStatusFilter,
} from "./seasonal/seasonal-utils";

interface AdminSeasonalStudioClientProps {
  initialWorkspace: AdminSeasonalWorkspaceDto;
}

export function AdminSeasonalStudioClient({
  initialWorkspace,
}: AdminSeasonalStudioClientProps) {
  const [workspace, setWorkspace] = useState<AdminSeasonalWorkspaceDto>(initialWorkspace);
  const [detail, setDetail] = useState<AdminSeasonalEventDetailDto | null>(
    initialWorkspace.selectedDetail,
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    initialWorkspace.selectedDetail?.event.id ?? initialWorkspace.events[0]?.id ?? null,
  );

  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [regenBannerOnChat, setRegenBannerOnChat] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const [eventSearch, setEventSearch] = useState("");
  const [eventStatusFilter, setEventStatusFilter] = useState<SeasonalStatusFilter>("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteRevisionTarget, setDeleteRevisionTarget] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newHint, setNewHint] = useState("");
  const [newStart, setNewStart] = useState(() => getDefaultUpcomingDates().start);
  const [newEnd, setNewEnd] = useState(() => getDefaultUpcomingDates().end);
  const [newLeadDays, setNewLeadDays] = useState(3);
  const [newGenerateBanner, setNewGenerateBanner] = useState(true);

  useBodyScrollLock(createOpen || deleteConfirmOpen || Boolean(deleteRevisionTarget));

  function openCreateModal() {
    const defaults = getDefaultUpcomingDates();
    setNewName("");
    setNewHint("");
    setNewStart(defaults.start);
    setNewEnd(defaults.end);
    setNewLeadDays(3);
    setNewGenerateBanner(true);
    setCreateError(null);
    setCreateOpen(true);
  }

  const activeRevision = useMemo(() => {
    if (!detail) return null;
    if (detail.event.activeRevisionId) {
      const matched = detail.revisions.find((r) => r.id === detail.event.activeRevisionId);
      if (matched) return matched;
    }
    return detail.revisions[0] ?? null;
  }, [detail]);

  function applyUpdatedDetail(nextDetail: AdminSeasonalEventDetailDto) {
    setDetail(nextDetail);
    setSelectedEventId(nextDetail.event.id);
    setWorkspace((prev) => ({
      ...prev,
      events: prev.events.map((ev) => (ev.id === nextDetail.event.id ? nextDetail.event : ev)),
      selectedDetail:
        prev.selectedDetail?.event.id === nextDetail.event.id ? nextDetail : prev.selectedDetail,
    }));
    if (nextDetail.event.isLiveNow || nextDetail.event.isPinned) {
      notifySeasonalUpdated();
    }
  }

  async function refreshWorkspace(targetEventId?: string | null) {
    const idToFetch = targetEventId ?? selectedEventId;
    const sp = idToFetch ? `?eventId=${encodeURIComponent(idToFetch)}` : "";
    const res = await fetch(`/api/admin/seasonal${sp}`, { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as AdminSeasonalWorkspaceDto & {
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || "Không thể tải dữ liệu mùa lễ.");
    }
    setWorkspace(data);
    setDetail(data.selectedDetail);
    setSelectedEventId(data.selectedDetail?.event.id ?? null);
    notifySeasonalUpdated();
  }

  async function handleSelectEvent(eventId: string) {
    setSelectedEventId(eventId);
    setLoadingDetail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/seasonal/events/${encodeURIComponent(eventId)}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as AdminSeasonalEventDetailDto & {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải chi tiết dịp lễ.");
        return;
      }
      setDetail(data);
    } catch {
      setError("Mất kết nối khi tải chi tiết dịp lễ.");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleToggleGlobal() {
    setBusyAction("global_toggle");
    setError(null);
    setNotice(null);
    try {
      const nextEnabled = !workspace.settings.globalEnabled;
      const res = await fetch("/api/admin/seasonal/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ globalEnabled: nextEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Không thể đổi trạng thái hiệu ứng toàn web.");
        return;
      }
      await refreshWorkspace();
      setNotice(
        nextEnabled ? "Đã bật hiệu ứng mùa lễ toàn web." : "Đã tắt khẩn cấp toàn bộ hiệu ứng.",
      );
    } catch {
      setError("Mất kết nối khi lưu cài đặt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTogglePin() {
    if (!detail) return;
    setBusyAction("pin");
    setError(null);
    setNotice(null);
    try {
      const nextPinnedId =
        workspace.settings.pinnedEventId === detail.event.id ? null : detail.event.id;
      const res = await fetch("/api/admin/seasonal/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinnedEventId: nextPinnedId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Không thể ghim dịp lễ.");
        return;
      }
      await refreshWorkspace(detail.event.id);
      setNotice(
        nextPinnedId
          ? `Đã ghim bật thử "${detail.event.name}" trên toàn web.`
          : "Đã bỏ ghim, hệ thống quay lại chạy tự động theo lịch.",
      );
    } catch {
      setError("Mất kết nối khi cập nhật ghim.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePrepareNow() {
    setBusyAction("prepare_now");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/seasonal/prepare-now", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        skipped?: string;
        prepared?: Array<{ name: string }>;
        failed?: Array<{ name: string; error: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể chạy kiểm tra lịch tự động.");
        return;
      }
      await refreshWorkspace();
      if (data.skipped) {
        setNotice(`Bỏ qua lượt chạy: ${data.skipped}`);
      } else if ((data.prepared?.length ?? 0) > 0) {
        setNotice(`Đã tự tạo sẵn hiệu ứng cho: ${data.prepared!.map((p) => p.name).join(", ")}.`);
      } else if ((data.failed?.length ?? 0) > 0) {
        setError(`Lỗi khi tạo: ${data.failed!.map((f) => `${f.name} (${f.error})`).join("; ")}`);
      } else {
        setNotice("Hiện chưa có dịp lễ nào nằm trong cửa sổ tạo trước.");
      }
    } catch {
      setError("Mất kết nối khi chạy kiểm tra lịch.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateInitial(regenerateBanner: boolean) {
    if (!detail) return;
    setBusyAction("generate");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ regenerateBanner }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        bannerWarning?: string | null;
        detail?: AdminSeasonalEventDetailDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tạo hiệu ứng bằng Gemini.");
        return;
      }
      if (data.detail) {
        applyUpdatedDetail(data.detail);
      } else {
        await refreshWorkspace(detail.event.id);
      }
      setNotice(
        data.bannerWarning
          ? `Đã tạo hiệu ứng vector thành công. (Lưu ý banner: ${data.bannerWarning})`
          : "Đã tạo xong phiên bản hiệu ứng mới bằng Gemini!",
      );
    } catch {
      setError("Mất kết nối hoặc quá thời gian khi gọi Gemini.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !chatInput.trim()) return;
    setBusyAction("chat");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}/chat`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: chatInput.trim(),
            regenerateBanner: regenBannerOnChat ? true : undefined,
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        bannerWarning?: string | null;
        detail?: AdminSeasonalEventDetailDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể gửi yêu cầu chỉnh sửa tới Gemini.");
        return;
      }
      setChatInput("");
      setRegenBannerOnChat(false);
      if (data.detail) {
        applyUpdatedDetail(data.detail);
      } else {
        await refreshWorkspace(detail.event.id);
      }
      setNotice(
        data.bannerWarning
          ? `Đã cập nhật bản mới theo yêu cầu. (Lưu ý banner: ${data.bannerWarning})`
          : "Gemini đã tạo phiên bản chỉnh sửa mới!",
      );
    } catch {
      setError("Mất kết nối khi chat với Gemini.");
    } finally {
      setBusyAction(null);
    }
  }

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    const nowMs = Date.now();
    return workspace.events.filter((ev) => {
      if (q && !ev.name.toLowerCase().includes(q) && !ev.slug.toLowerCase().includes(q)) {
        return false;
      }
      if (eventStatusFilter === "live") return ev.isLiveNow || ev.isPinned;
      if (eventStatusFilter === "upcoming") return new Date(ev.startsAt).getTime() > nowMs;
      if (eventStatusFilter === "failed") return ev.status === "failed";
      if (eventStatusFilter === "past") return new Date(ev.endsAt).getTime() <= nowMs;
      return true;
    });
  }, [workspace.events, eventSearch, eventStatusFilter]);

  async function handleDeleteRevision(revisionId: string, version: number) {
    if (!detail) return;
    setBusyAction(`del-rev-${revisionId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}/revisions/${encodeURIComponent(revisionId)}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        detail?: AdminSeasonalEventDetailDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể xóa phiên bản.");
        return;
      }
      if (data.detail) {
        applyUpdatedDetail(data.detail);
      } else {
        await refreshWorkspace(detail.event.id);
      }
      setDeleteRevisionTarget(null);
      setNotice(`Đã xóa phiên bản v${version}.`);
    } catch {
      setError("Mất kết nối khi xóa phiên bản.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleActivateRevision(revisionId: string, version: number) {
    if (!detail) return;
    setBusyAction(`rev-${revisionId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}/revisions/${encodeURIComponent(revisionId)}/activate`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        detail?: AdminSeasonalEventDetailDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể khôi phục phiên bản.");
        return;
      }
      if (data.detail) {
        applyUpdatedDetail(data.detail);
      } else {
        await refreshWorkspace(detail.event.id);
      }
      setNotice(`Đã chuyển về phiên bản v${version}.`);
    } catch {
      setError("Mất kết nối khi khôi phục phiên bản.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUploadManualBanner(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !detail) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Ảnh banner tối đa 5 MB.");
      return;
    }

    setBusyAction("upload_banner");
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("banner", file);
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}/banner`,
        {
          method: "POST",
          body: formData,
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        detail?: AdminSeasonalEventDetailDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải ảnh banner lên.");
        return;
      }
      if (data.detail) {
        applyUpdatedDetail(data.detail);
      } else {
        await refreshWorkspace(detail.event.id);
      }
      setNotice("Đã tải ảnh banner thủ công lên R2!");
    } catch {
      setError("Mất kết nối khi tải ảnh banner.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleEventEnabled() {
    if (!detail) return;
    setBusyAction("toggle_event");
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isEnabled: !detail.event.isEnabled }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Không thể cập nhật trạng thái dịp lễ.");
        return;
      }
      await refreshWorkspace(detail.event.id);
    } catch {
      setError("Mất kết nối khi cập nhật dịp lễ.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveEventDates(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const form = new FormData(e.currentTarget);
    const nameVal = String(form.get("name") || "").trim();
    const startVal = String(form.get("startsAt") || "");
    const endVal = String(form.get("endsAt") || "");
    const leadVal = Number(form.get("leadDays") || 3);
    const hintVal = String(form.get("occasionHint") || "");
    const autoGenerateVal = form.get("autoGenerate") === "on";
    const generateBannerVal = form.get("generateBanner") === "on";

    if (nameVal.length < 2) {
      setError("Vui lòng nhập tên dịp lễ tối thiểu 2 ký tự.");
      return;
    }

    setBusyAction("save_event");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: nameVal,
            occasionHint: hintVal,
            startsAt: dateInputToVnIso(startVal),
            endsAt: dateInputToVnIso(endVal),
            leadDays: leadVal,
            autoGenerate: autoGenerateVal,
            generateBanner: generateBannerVal,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Không thể lưu lịch dịp lễ.");
        return;
      }
      await refreshWorkspace(detail.event.id);
      setNotice("Đã lưu cài đặt lịch dịp lễ.");
    } catch {
      setError("Mất kết nối khi lưu lịch.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteEvent() {
    if (!detail) return;
    setBusyAction("delete_event");
    setDeleteError(null);
    try {
      const deletedName = detail.event.name;
      const res = await fetch(
        `/api/admin/seasonal/events/${encodeURIComponent(detail.event.id)}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.error?.message || "Không thể xóa dịp lễ.");
        return;
      }
      setDeleteConfirmOpen(false);
      await refreshWorkspace(null);
      setNotice(`Đã xóa dịp "${deletedName}".`);
    } catch {
      setDeleteError("Mất kết nối khi xóa dịp lễ.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusyAction("create_event");
    setCreateError(null);
    try {
      const res = await fetch("/api/admin/seasonal/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          occasionHint: newHint.trim(),
          startsAt: dateInputToVnIso(newStart),
          endsAt: dateInputToVnIso(newEnd),
          leadDays: newLeadDays,
          generateBanner: newGenerateBanner,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        event?: SeasonalEventDto;
        error?: { message?: string };
      };
      if (!res.ok || !data.event) {
        setCreateError(data.error?.message || "Không thể thêm dịp lễ mới.");
        return;
      }
      setCreateOpen(false);
      setNewName("");
      setNewHint("");
      await refreshWorkspace(data.event.id);
      setNotice(`Đã thêm dịp "${data.event.name}".`);
    } catch {
      setCreateError("Mất kết nối khi thêm dịp lễ.");
    } finally {
      setBusyAction(null);
    }
  }

  if (!workspace.migrationReady) {
    return (
      <section className="rounded-2xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-6 space-y-2 text-[var(--status-warning)]">
        <div className="flex items-center gap-2 font-bold">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          <h1>Chưa chạy migration 0016 trên Supabase</h1>
        </div>
        <p className="text-sm leading-relaxed">
          Hãy chạy file <code>supabase/migrations/0016_seasonal_ai_studio.sql</code> trong Supabase
          SQL Editor để khởi tạo 4 bảng dữ liệu và lịch dịp lễ 2026–2028, sau đó tải lại trang này.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
              <h1 className="text-xl font-bold tracking-[-0.02em]">
                Hiệu ứng mùa lễ &amp; AI Studio
              </h1>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              Tự tạo hiệu ứng vector bằng Gemini và banner AI bằng Cloudflare Flux / Gemini trước
              ngày chuyển mùa; ngày thường tự tắt hẳn. Chỉ Admin mới truy cập và chat chỉnh sửa.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction === "global_toggle"}
              onClick={() => void handleToggleGlobal()}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                workspace.settings.globalEnabled
                  ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                  : "bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
              }`}
            >
              {busyAction === "global_toggle" ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Power className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {workspace.settings.globalEnabled ? "Toàn web: Đang bật" : "Toàn web: Đang tắt"}
            </button>

            <button
              type="button"
              disabled={busyAction === "prepare_now" || !workspace.capabilities.geminiConfigured}
              title={
                !workspace.capabilities.geminiConfigured
                  ? "Cần cấu hình GEMINI_API_KEY để chạy tự động"
                  : undefined
              }
              onClick={() => void handlePrepareNow()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${busyAction === "prepare_now" ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Chạy lịch ngay
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Thêm dịp lễ
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span
            className={`rounded-full px-2.5 py-1 ${
              workspace.capabilities.geminiConfigured
                ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                : "bg-[var(--status-warning-soft)] text-[var(--status-warning)]"
            }`}
          >
            Text AI:{" "}
            {workspace.capabilities.geminiConfigured
              ? `${workspace.capabilities.textModel} (${workspace.capabilities.geminiProvider})`
              : "Chưa cấu hình GEMINI_API_KEY"}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 ${
              workspace.capabilities.cloudflareAiConfigured
                ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                : "bg-[var(--status-warning-soft)] text-[var(--status-warning)]"
            }`}
          >
            Ảnh AI:{" "}
            {workspace.capabilities.cloudflareAiConfigured
              ? "Cloudflare Flux (Miễn phí)"
              : "Chưa có CLOUDFLARE_AI_TOKEN (local)"}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 ${
              workspace.capabilities.r2Configured
                ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                : "bg-[var(--status-warning-soft)] text-[var(--status-warning)]"
            }`}
          >
            Banner R2: {workspace.capabilities.r2Configured ? "Sẵn sàng" : "Chưa cấu hình"}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 ${
              workspace.capabilities.cronSecretConfigured
                ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                : "bg-[var(--bg-subtle)] text-[var(--ink-muted)]"
            }`}
          >
            Cron Secret: {workspace.capabilities.cronSecretConfigured ? "Đã gắn" : "Chưa gắn"}
          </span>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-lg items-start justify-between gap-2.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)] shadow-lg md:bottom-6"
        >
          <span className="break-words">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Đóng thông báo lỗi"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-lg items-start justify-between gap-2.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm text-[var(--status-finalized)] shadow-lg md:bottom-6"
        >
          <span className="break-words">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <SeasonalEventSidebar
          totalCount={workspace.events.length}
          filteredEvents={filteredEvents}
          selectedEventId={selectedEventId}
          eventSearch={eventSearch}
          eventStatusFilter={eventStatusFilter}
          onSearchChange={setEventSearch}
          onStatusFilterChange={setEventStatusFilter}
          onSelectEvent={(eventId) => void handleSelectEvent(eventId)}
        />

        <div className="min-w-0 space-y-5">
          {loadingDetail ? (
            <div
              role="status"
              className="flex h-64 items-center justify-center rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] text-sm text-[var(--ink-muted)]"
            >
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Đang tải thông tin dịp lễ…
            </div>
          ) : !detail ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-6 py-12 text-center">
              <Sparkles className="h-7 w-7 text-[var(--accent-brick)]" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--ink-primary)]">
                  Chưa có dịp lễ nào
                </h2>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Thêm dịp lễ đầu tiên để Gemini tạo hiệu ứng và hẹn lịch tự động theo mùa.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Thêm dịp lễ
              </button>
            </div>
          ) : (
            <>
              <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold">{detail.event.name}</h2>
                      <EventStatusBadge ev={detail.event} />
                    </div>
                    {detail.event.lastError && (
                      <p className="text-xs text-[var(--status-danger)]">
                        Lỗi gần nhất: {detail.event.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === "pin" || !detail.event.activeRevisionId}
                      title={
                        !detail.event.activeRevisionId
                          ? "Hãy tạo ít nhất 1 phiên bản hiệu ứng trước khi ghim"
                          : undefined
                      }
                      onClick={() => void handleTogglePin()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      {busyAction === "pin" ? (
                        <>
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          Đang cập nhật…
                        </>
                      ) : workspace.settings.pinnedEventId === detail.event.id ? (
                        <>
                          <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                          Bỏ ghim
                        </>
                      ) : (
                        <>
                          <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                          Ghim bật thử
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={busyAction === "toggle_event"}
                      onClick={() => void handleToggleEventEnabled()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      {busyAction === "toggle_event" && (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      {detail.event.isEnabled ? "Tắt dịp này" : "Bật dịp này"}
                    </button>

                    <button
                      type="button"
                      disabled={
                        busyAction === "upload_banner" || !workspace.capabilities.r2Configured
                      }
                      onClick={() => bannerInputRef.current?.click()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      {busyAction === "upload_banner" ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Tải ảnh banner
                    </button>
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      tabIndex={-1}
                      aria-hidden="true"
                      className="hidden"
                      onChange={(e) => void handleUploadManualBanner(e)}
                    />

                    <button
                      type="button"
                      disabled={
                        busyAction === "generate" || !workspace.capabilities.geminiConfigured
                      }
                      title={
                        !workspace.capabilities.geminiConfigured
                          ? "Cần cấu hình GEMINI_API_KEY để tạo hiệu ứng AI"
                          : undefined
                      }
                      onClick={() => void handleGenerateInitial(detail.event.generateBanner)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-50"
                    >
                      {busyAction === "generate" ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {activeRevision ? "Tạo lại từ đầu" : "Tạo mới bằng Gemini"}
                    </button>
                  </div>
                </div>

                <SeasonalPreviewStage
                  config={activeRevision?.config ?? null}
                  bannerUrl={activeRevision?.bannerUrl ?? null}
                  seed={activeRevision?.id ?? detail.event.id}
                  eventName={detail.event.name}
                />
              </section>

              <SeasonalChatPanel
                messages={detail.messages}
                activeRevisionVersion={activeRevision?.version ?? null}
                busyAction={busyAction}
                geminiConfigured={workspace.capabilities.geminiConfigured}
                chatInput={chatInput}
                regenBannerOnChat={regenBannerOnChat}
                onChatInputChange={setChatInput}
                onRegenBannerChange={setRegenBannerOnChat}
                onSendChat={(e) => void handleSendChat(e)}
              />

              <SeasonalScheduleAndRevisions
                detail={detail}
                busyAction={busyAction}
                onSaveEventDates={(e) => void handleSaveEventDates(e)}
                onRequestDeleteEvent={() => {
                  setDeleteError(null);
                  setDeleteConfirmOpen(true);
                }}
                onActivateRevision={(revId, version) => void handleActivateRevision(revId, version)}
                onRequestDeleteRevision={setDeleteRevisionTarget}
              />
            </>
          )}
        </div>
      </div>

      <SeasonalEventModals
        detail={detail}
        busyAction={busyAction}
        deleteRevisionTarget={deleteRevisionTarget}
        onCloseDeleteRevision={() => setDeleteRevisionTarget(null)}
        onConfirmDeleteRevision={(revId, version) => void handleDeleteRevision(revId, version)}
        deleteConfirmOpen={deleteConfirmOpen}
        deleteError={deleteError}
        onCloseDeleteEvent={() => setDeleteConfirmOpen(false)}
        onConfirmDeleteEvent={() => void handleDeleteEvent()}
        createOpen={createOpen}
        createError={createError}
        newName={newName}
        newHint={newHint}
        newStart={newStart}
        newEnd={newEnd}
        newLeadDays={newLeadDays}
        newGenerateBanner={newGenerateBanner}
        onCloseCreate={() => setCreateOpen(false)}
        onNewNameChange={setNewName}
        onNewHintChange={setNewHint}
        onNewStartChange={setNewStart}
        onNewEndChange={setNewEnd}
        onNewLeadDaysChange={setNewLeadDays}
        onNewGenerateBannerChange={setNewGenerateBanner}
        onSubmitCreate={(e) => void handleCreateEvent(e)}
      />
    </div>
  );
}
