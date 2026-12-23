"use client";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  History,
  LoaderCircle,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Power,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type {
  AdminSeasonalEventDetailDto,
  AdminSeasonalWorkspaceDto,
  SeasonalEventDto,
} from "@/lib/data/seasonal";
import { SeasonalPreviewStage } from "./SeasonalPreviewStage";

interface AdminSeasonalStudioClientProps {
  initialWorkspace: AdminSeasonalWorkspaceDto;
}

const CHAT_SUGGESTIONS = [
  "Giảm mật độ thưa hơn và rơi chậm, dịu mắt hơn",
  "Đổi sang tông màu ấm sang trọng hơn, dễ nhìn trên nền tối",
  "Thêm họa tiết đặc trưng của dịp lễ này bằng SVG đơn giản",
  "Viết lại tiêu đề và lời chúc ngắn gọn, vui tươi hơn cho hội bạn",
];

function formatDateVn(iso: string): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function toDateInputValue(iso: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(iso));
    const y = parts.find((p) => p.type === "year")?.value ?? "2027";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return "2027-01-01";
  }
}

function getDefaultUpcomingDates(): { start: string; end: string } {
  const start = new Date();
  start.setDate(start.getDate() + 14);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return {
    start: toDateInputValue(start.toISOString()),
    end: toDateInputValue(end.toISOString()),
  };
}

function dateInputToVnIso(dateStr: string): string {
  return `${dateStr}T00:00:00+07:00`;
}

function formatRevisionSource(source: string): string {
  if (source === "admin_chat") return "Chat";
  if (source === "cron") return "Cron";
  if (source === "preset") return "Tải thủ công";
  return "Tạo mới";
}

function formatBannerModelBadge(modelImage: string | null): string | null {
  if (!modelImage) return null;
  if (modelImage === "manual_upload") return "Tải tay";
  if (modelImage.includes("flux")) return "Flux";
  if (modelImage.includes("gemini") || modelImage.includes("banana")) return "Gemini Img";
  return "AI Img";
}

function notifySeasonalUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("go-and-go:seasonal-updated"));
  }
}

function EventStatusBadge({ ev }: { ev: SeasonalEventDto }) {
  if (ev.isPinned) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-brick-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-brick)]">
        <Pin className="h-2.5 w-2.5" aria-hidden="true" />
        Đang ghim
      </span>
    );
  }
  if (ev.isLiveNow) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-finalized)]">
        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
        Đang phát
      </span>
    );
  }
  if (!ev.isEnabled) {
    return (
      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
        Đã tắt
      </span>
    );
  }
  if (ev.status === "ready" || ev.activeRevisionId) {
    return (
      <span className="rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-finalized)]">
        Sẵn sàng
      </span>
    );
  }
  if (ev.status === "failed") {
    return (
      <span className="rounded-full bg-[var(--status-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
        Lỗi ({ev.retryCount})
      </span>
    );
  }
  return (
    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
      Đã hẹn
    </span>
  );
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
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const [eventSearch, setEventSearch] = useState("");
  const [eventStatusFilter, setEventStatusFilter] = useState<
    "all" | "live" | "upcoming" | "failed" | "past"
  >("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteRevisionTarget, setDeleteRevisionTarget] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [newName, setNewName] = useState("");
  const [newHint, setNewHint] = useState("");
  const [newStart, setNewStart] = useState(() => getDefaultUpcomingDates().start);
  const [newEnd, setNewEnd] = useState(() => getDefaultUpcomingDates().end);
  const [newLeadDays, setNewLeadDays] = useState(3);
  const [newGenerateBanner, setNewGenerateBanner] = useState(true);

  useBodyScrollLock(createOpen || deleteConfirmOpen || Boolean(deleteRevisionTarget));

  const isChatting = busyAction === "chat" || busyAction === "generate";

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [detail?.messages.length, isChatting]);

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
      events: prev.events.map((ev) =>
        ev.id === nextDetail.event.id ? nextDetail.event : ev,
      ),
      selectedDetail:
        prev.selectedDetail?.event.id === nextDetail.event.id
          ? nextDetail
          : prev.selectedDetail,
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
      setNotice(nextEnabled ? "Đã bật hiệu ứng mùa lễ toàn web." : "Đã tắt khẩn cấp toàn bộ hiệu ứng.");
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
                Hiệu ứng mùa lễ & AI Studio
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
        {/* Events Sidebar */}
        <aside className="h-fit max-h-72 space-y-2 overflow-y-auto rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-3.5 lg:max-h-[820px]">
          <div className="flex items-center gap-1.5 px-1.5 pb-1 text-xs font-bold text-[var(--ink-muted)]">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            Lịch dịp lễ ({filteredEvents.length}/{workspace.events.length})
          </div>
          <input
            type="search"
            value={eventSearch}
            onChange={(e) => setEventSearch(e.target.value)}
            placeholder="Tìm dịp lễ..."
            aria-label="Tìm dịp lễ"
            className="min-h-9 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
          />
          <div className="flex flex-wrap gap-1 pb-1">
            {(
              [
                ["all", "Tất cả"],
                ["live", "Đang chạy"],
                ["upcoming", "Sắp tới"],
                ["failed", "Lỗi"],
                ["past", "Đã qua"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={eventStatusFilter === val}
                onClick={() => setEventStatusFilter(val)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  eventStatusFilter === val
                    ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                    : "bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {filteredEvents.map((ev) => {
            const active = ev.id === selectedEventId;
            return (
              <button
                key={ev.id}
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => void handleSelectEvent(ev.id)}
                className={`w-full space-y-1 rounded-xl border p-3 text-left transition-colors ${
                  active
                    ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)]/50"
                    : "border-[var(--border-paper)] bg-[var(--bg-paper)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold text-[var(--ink-primary)]">
                    {ev.name}
                  </span>
                  <EventStatusBadge ev={ev} />
                </div>
                <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                  {formatDateVn(ev.startsAt)} → {formatDateVn(ev.endsAt)} · tạo trước{" "}
                  {ev.leadDays}n
                </p>
              </button>
            );
          })}
        </aside>

        {/* Main Workspace */}
        <div className="space-y-5 min-w-0">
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
                      disabled={
                        busyAction === "pin" || !detail.event.activeRevisionId
                      }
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
                      disabled={busyAction === "upload_banner" || !workspace.capabilities.r2Configured}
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

              {/* Gemini Admin Chat */}
              <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
                    <h3 className="text-base font-bold">Chat chỉnh sửa với Gemini (chỉ Admin)</h3>
                  </div>
                  {activeRevision && (
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                      Đang sửa: v{activeRevision.version}
                    </span>
                  )}
                </div>

                <div
                  ref={chatScrollRef}
                  className="max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3"
                >
                  {detail.messages.length === 0 && busyAction !== "chat" ? (
                    <p className="py-4 text-center text-xs text-[var(--ink-muted)]">
                      Chưa có cuộc trao đổi nào. Nhắn yêu cầu tiếng Việt bên dưới để Gemini tinh
                      chỉnh hiệu ứng, màu sắc, mật độ hoặc vẽ lại banner.
                    </p>
                  ) : (
                    <>
                      {detail.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                              m.role === "user"
                                ? "bg-[var(--accent-brick-solid)] text-white"
                                : "border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
                            }`}
                          >
                            {m.content}
                          </div>
                        </div>
                      ))}
                      {busyAction === "chat" && (
                        <div className="flex justify-start">
                          <div
                            role="status"
                            className="inline-flex items-center gap-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--ink-secondary)]"
                          >
                            <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
                            <span>Gemini đang tạo phiên bản mới…</span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {CHAT_SUGGESTIONS.map((tip) => (
                    <button
                      key={tip}
                      type="button"
                      onClick={() => setChatInput(tip)}
                      className="min-h-8 rounded-full border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 py-1.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      {tip}
                    </button>
                  ))}
                </div>

                <form onSubmit={(e) => void handleSendChat(e)} className="space-y-2.5">
                  <label htmlFor="seasonal-chat-input" className="sr-only">
                    Yêu cầu chỉnh sửa hiệu ứng mùa lễ gửi Gemini
                  </label>
                  <textarea
                    id="seasonal-chat-input"
                    rows={2}
                    maxLength={600}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ví dụ: Cho hoa mai nhỏ hơn, rơi chậm lại, đổi viền trên sang đỏ vàng ấm..."
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--ink-secondary)]">
                      <input
                        type="checkbox"
                        checked={regenBannerOnChat}
                        onChange={(e) => setRegenBannerOnChat(e.target.checked)}
                        className="h-4 w-4 accent-[var(--accent-brick)]"
                      />
                      Tạo lại cả ảnh banner AI trên R2
                    </label>
                    <button
                      type="submit"
                      disabled={
                        busyAction === "chat" ||
                        !chatInput.trim() ||
                        !workspace.capabilities.geminiConfigured
                      }
                      title={
                        !workspace.capabilities.geminiConfigured
                          ? "Cần cấu hình GEMINI_API_KEY để sử dụng chat AI"
                          : undefined
                      }
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-50"
                    >
                      {busyAction === "chat" ? (
                        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4" aria-hidden="true" />
                      )}
                      {busyAction === "chat" ? "Đang tạo bản mới…" : "Gửi yêu cầu"}
                    </button>
                  </div>
                </form>
              </section>

              {/* Schedule Editor & Revision History */}
              <div className="grid gap-5 md:grid-cols-2">
                <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Chỉnh lịch & gợi ý dịp lễ</h3>
                    <button
                      type="button"
                      disabled={busyAction === "delete_event"}
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteConfirmOpen(true);
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Xóa dịp
                    </button>
                  </div>

                  <form
                    key={`${detail.event.id}-${detail.event.updatedAt}`}
                    onSubmit={(e) => void handleSaveEventDates(e)}
                    className="space-y-3 text-xs"
                  >
                    <label className="space-y-1 block">
                      <span className="font-semibold text-[var(--ink-secondary)]">
                        Tên dịp lễ
                      </span>
                      <input
                        type="text"
                        name="name"
                        required
                        maxLength={80}
                        defaultValue={detail.event.name}
                        className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="space-y-1 block">
                        <span className="font-semibold text-[var(--ink-secondary)]">
                          Bắt đầu (00:00 VN)
                        </span>
                        <input
                          type="date"
                          name="startsAt"
                          defaultValue={toDateInputValue(detail.event.startsAt)}
                          className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
                        />
                      </label>
                      <label className="space-y-1 block">
                        <span className="font-semibold text-[var(--ink-secondary)]">
                          Kết thúc (00:00 VN)
                        </span>
                        <input
                          type="date"
                          name="endsAt"
                          defaultValue={toDateInputValue(detail.event.endsAt)}
                          className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <label className="space-y-1 block">
                        <span className="font-semibold text-[var(--ink-secondary)]">
                          Tự tạo trước (số ngày)
                        </span>
                        <input
                          type="number"
                          name="leadDays"
                          min={0}
                          max={30}
                          defaultValue={detail.event.leadDays}
                          className="min-h-10 w-28 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-3 pb-1.5">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink-secondary)]">
                          <input
                            type="checkbox"
                            name="autoGenerate"
                            defaultChecked={detail.event.autoGenerate}
                            className="h-4 w-4 accent-[var(--accent-brick)]"
                          />
                          <span>Tự tạo bằng Cron</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink-secondary)]">
                          <input
                            type="checkbox"
                            name="generateBanner"
                            defaultChecked={detail.event.generateBanner}
                            className="h-4 w-4 accent-[var(--accent-brick)]"
                          />
                          <span>Kèm ảnh banner AI</span>
                        </label>
                      </div>
                    </div>

                    <label className="space-y-1 block">
                      <span className="font-semibold text-[var(--ink-secondary)]">
                        Gợi ý cho Gemini
                      </span>
                      <textarea
                        name="occasionHint"
                        rows={2}
                        defaultValue={detail.event.occasionHint}
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 py-2"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={busyAction === "save_event"}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                    >
                      {busyAction === "save_event" && (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      {busyAction === "save_event" ? "Đang lưu…" : "Lưu lịch"}
                    </button>
                  </form>
                </section>

                <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
                  <h3 className="flex items-center gap-2 text-sm font-bold">
                    <History className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
                    Phiên bản đã tạo ({detail.revisions.length})
                  </h3>

                  {detail.revisions.length === 0 ? (
                    <p className="text-xs text-[var(--ink-muted)]">
                      Chưa có phiên bản nào cho dịp này.
                    </p>
                  ) : (
                    <ul className="space-y-2 max-h-60 overflow-y-auto">
                      {detail.revisions.map((rev) => {
                        const isActive = rev.id === detail.event.activeRevisionId;
                        const modelBadge = formatBannerModelBadge(rev.modelImage);
                        const showThumb = Boolean(rev.bannerUrl) && !failedThumbIds[rev.id];
                        return (
                          <li
                            key={rev.id}
                            className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                              isActive
                                ? "border-[var(--status-finalized)] bg-[var(--status-finalized-soft)]/50"
                                : "border-[var(--border-paper)] bg-[var(--bg-paper)]"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                {showThumb && (
                                  <img
                                    src={rev.bannerUrl!}
                                    alt={`Banner v${rev.version}`}
                                    loading="lazy"
                                    onError={() =>
                                      setFailedThumbIds((prev) => ({ ...prev, [rev.id]: true }))
                                    }
                                    className="h-7 w-12 shrink-0 rounded-md border border-[var(--border-paper)] object-cover"
                                  />
                                )}
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold">
                                      v{rev.version}{" "}
                                      <span className="font-normal text-[var(--ink-muted)]">
                                        · {formatRevisionSource(rev.source)}
                                      </span>
                                    </span>
                                    {modelBadge && (
                                      <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
                                        {modelBadge}
                                      </span>
                                    )}
                                  </div>
                                  {rev.summary && (
                                    <p className="text-[var(--ink-secondary)] line-clamp-2">
                                      {rev.summary}
                                    </p>
                                  )}
                                </div>
                              </div>
                              {isActive ? (
                                <span className="shrink-0 font-semibold text-[var(--status-finalized)]">
                                  Đang chọn
                                </span>
                              ) : (
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={busyAction === `rev-${rev.id}`}
                                    onClick={() => void handleActivateRevision(rev.id, rev.version)}
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-[var(--accent-brick)] hover:bg-[var(--accent-brick-soft)] disabled:opacity-50"
                                  >
                                    {busyAction === `rev-${rev.id}` && (
                                      <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
                                    )}
                                    {busyAction === `rev-${rev.id}` ? "Đang đổi…" : "Khôi phục"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyAction === `del-rev-${rev.id}`}
                                    aria-label={`Xóa phiên bản v${rev.version}`}
                                    onClick={() =>
                                      setDeleteRevisionTarget({ id: rev.id, version: rev.version })
                                    }
                                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Delete Revision Confirm Modal */}
      {deleteRevisionTarget && (
        <ModalFrame
          titleId="admin-delete-rev-title"
          size="md"
          onClose={() => setDeleteRevisionTarget(null)}
          disableDismiss={busyAction === `del-rev-${deleteRevisionTarget.id}`}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-delete-rev-title" className="text-base font-bold">
              Xóa phiên bản v{deleteRevisionTarget.version}?
            </h2>
            <button
              type="button"
              disabled={busyAction === `del-rev-${deleteRevisionTarget.id}`}
              onClick={() => setDeleteRevisionTarget(null)}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Phiên bản <strong>v{deleteRevisionTarget.version}</strong> sẽ bị xóa vĩnh viễn.
                Ảnh banner trên R2 (nếu không còn phiên bản khác dùng) cũng sẽ được dọn sạch.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyAction === `del-rev-${deleteRevisionTarget.id}`}
                onClick={() => setDeleteRevisionTarget(null)}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyAction === `del-rev-${deleteRevisionTarget.id}`}
                onClick={() =>
                  void handleDeleteRevision(
                    deleteRevisionTarget.id,
                    deleteRevisionTarget.version,
                  )
                }
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {busyAction === `del-rev-${deleteRevisionTarget.id}` && (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>Xóa phiên bản</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {/* Delete Event Confirm Modal */}
      {deleteConfirmOpen && detail && (
        <ModalFrame
          titleId="admin-delete-seasonal-title"
          size="md"
          onClose={() => setDeleteConfirmOpen(false)}
          disableDismiss={busyAction === "delete_event"}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-delete-seasonal-title" className="text-lg font-bold text-[var(--ink-primary)]">
              Xác nhận xóa dịp lễ
            </h2>
            <button
              type="button"
              disabled={busyAction === "delete_event"}
              onClick={() => setDeleteConfirmOpen(false)}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
            <div className="flex items-start gap-3 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="break-words font-semibold">
                  Bạn sắp xóa vĩnh viễn dịp &ldquo;{detail.event.name}&rdquo;
                </p>
                <p className="text-xs opacity-90">
                  Toàn bộ {detail.revisions.length} phiên bản hiệu ứng, ảnh banner trên Cloudflare R2
                  và lịch sử chat Gemini của dịp lễ này sẽ bị xóa vĩnh viễn.
                </p>
              </div>
            </div>
            {deleteError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
              >
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyAction === "delete_event"}
                onClick={() => setDeleteConfirmOpen(false)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyAction === "delete_event"}
                onClick={() => void handleDeleteEvent()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
              >
                {busyAction === "delete_event" && (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {busyAction === "delete_event" ? "Đang xóa…" : "Xóa vĩnh viễn"}
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {/* Add Event Modal */}
      {createOpen && (
        <ModalFrame
          titleId="create-seasonal-title"
          size="md"
          onClose={() => setCreateOpen(false)}
          disableDismiss={busyAction === "create_event"}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="create-seasonal-title" className="text-lg font-bold">
              Thêm dịp lễ mới
            </h2>
            <button
              type="button"
              disabled={busyAction === "create_event"}
              onClick={() => setCreateOpen(false)}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <form
            onSubmit={(e) => void handleCreateEvent(e)}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-5 text-sm"
          >
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Tên dịp lễ *</span>
              <input
                type="text"
                required
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ví dụ: Trung Thu 2028"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Gợi ý phong cách cho Gemini</span>
              <textarea
                rows={2}
                maxLength={320}
                value={newHint}
                onChange={(e) => setNewHint(e.target.value)}
                placeholder="Màu sắc, họa tiết đặc trưng, không khí..."
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold">Bắt đầu</span>
                <input
                  type="date"
                  required
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold">Kết thúc</span>
                <input
                  type="date"
                  required
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs">
                <span>Tạo trước:</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={newLeadDays}
                  onChange={(e) => setNewLeadDays(Number(e.target.value))}
                  className="min-h-9 w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2"
                />
                <span>ngày</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={newGenerateBanner}
                  onChange={(e) => setNewGenerateBanner(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent-brick)]"
                />
                Kèm ảnh banner AI
              </label>
            </div>
            {createError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
              >
                {createError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyAction === "create_event"}
                onClick={() => setCreateOpen(false)}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busyAction === "create_event"}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
              >
                {busyAction === "create_event" && (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                {busyAction === "create_event" ? "Đang tạo…" : "Thêm dịp lễ"}
              </button>
            </div>
          </form>
        </ModalFrame>
      )}
    </div>
  );
}

