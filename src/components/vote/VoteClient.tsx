"use client";

import { AlertCircle, Camera, Lock, Plus, UserPlus, Utensils } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { PhotoLightbox } from "@/components/photos/PhotoLightbox";
import { PhotoUploadSheet } from "@/components/photos/PhotoUploadSheet";
import { ManualPlaceModal } from "@/components/places/ManualPlaceModal";
import { useGroupRealtime } from "@/components/shell/useGroupRealtime";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { trackEvent } from "@/lib/analytics/client";
import { formatVietnamDateLabel } from "@/lib/domain/timezone";
import type { PlaceCategory, PollDetail, TodayPollPayload } from "@/lib/domain/types";
import { FinalizedPlaceCard } from "./FinalizedPlaceCard";
import { NominationListSection } from "./NominationListSection";
import { PollHeaderCard } from "./PollHeaderCard";
import { PollPhotoGrid } from "./PollPhotoGrid";

interface VoteClientProps {
  groupId: string;
  initialData: TodayPollPayload;
  viewingPollDetail?: PollDetail | null;
}

export function VoteClient({
  groupId,
  initialData,
  viewingPollDetail = null,
}: VoteClientProps) {
  const router = useRouter();
  const [data, setData] = useState<TodayPollPayload>(initialData);
  const [historicalPoll, setHistoricalPoll] = useState<PollDetail | null>(viewingPollDetail);
  const viewingPollId = viewingPollDetail?.poll.id ?? null;

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    setHistoricalPoll(viewingPollDetail);
  }, [viewingPollDetail]);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [manualWinnerId, setManualWinnerId] = useState<string>("");
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [pendingVoteIds, setPendingVoteIds] = useState<Record<string, boolean>>({});
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingAfterAuth, setPendingAfterAuth] = useState<
    "join" | "manual" | "upload" | { type: "vote"; nominationId: string; currentlyVoted: boolean } | null
  >(null);
  const resumedRef = useRef(false);

  const refreshToday = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/today`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const fresh = (await res.json()) as TodayPollPayload;
      setData(fresh);
      if (viewingPollId) {
        const histRes = await fetch(`/api/groups/${groupId}/polls/${viewingPollId}`, {
          cache: "no-store",
        });
        if (histRes.ok) {
          const histJson = (await histRes.json()) as { pollDetail?: PollDetail };
          if (histJson.pollDetail) setHistoricalPoll(histJson.pollDetail);
        }
      } else {
        setHistoricalPoll(null);
      }
    } catch {
      // Mất mạng sẽ được OfflineBanner xử lý và tự tải lại khi online
    }
  }, [groupId, viewingPollId]);

  useGroupRealtime(groupId, refreshToday, data.isMember);

  useEffect(() => {
    if (!data.isAuthenticated || data.isExpired || resumedRef.current) return;
    const pending = consumePendingAuthAction(
      (a): a is Extract<PendingAuthAction, { type: "vote_action" }> =>
        a.type === "vote_action" && a.groupId === groupId,
    );
    if (!pending) return;
    resumedRef.current = true;

    void (async () => {
      let currentPollId = data.pollDetail?.poll.id ?? null;
      if (!data.isMember) {
        setBusyAction("join");
        try {
          const joinRes = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
          if (!joinRes.ok) return;
          const freshRes = await fetch(`/api/groups/${groupId}/polls/today`, { cache: "no-store" });
          if (freshRes.ok) {
            const fresh = (await freshRes.json()) as TodayPollPayload;
            setData(fresh);
            currentPollId = fresh.pollDetail?.poll.id ?? null;
          }
          router.refresh();
        } finally {
          setBusyAction(null);
        }
      }

      const intent = pending.intent;
      if (intent === "manual") {
        setManualOpen(true);
      } else if (intent === "upload") {
        setUploadOpen(true);
      } else if (typeof intent === "object" && intent.type === "vote" && currentPollId) {
        const res = await fetch(`/api/groups/${groupId}/polls/${currentPollId}/votes`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nominationId: intent.nominationId,
            selected: !intent.currentlyVoted,
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { pollDetail?: PollDetail };
          if (json.pollDetail) {
            setData((prev) => ({ ...prev, pollDetail: json.pollDetail ?? prev.pollDetail }));
          }
        }
      }
    })();
  }, [data.isAuthenticated, data.isMember, data.isExpired, data.pollDetail?.poll.id, groupId, router]);

  const activePollDetail = historicalPoll ?? data.pollDetail;
  const displayDate = activePollDetail?.poll.pollDate ?? data.vietnamDate;
  const dateLabel = formatVietnamDateLabel(displayDate);
  const isOwner = data.myRole === "owner";
  const isMember = data.isMember;
  const canPostPhotoNow = Boolean(
    !historicalPoll &&
      activePollDetail &&
      activePollDetail.poll.status !== "expired" &&
      !data.isExpired,
  );

  async function joinRoomDirectly(): Promise<boolean> {
    setBusyAction("join");
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
      if (res.status === 401) {
        setPendingAfterAuth("join");
        setAuthModalOpen(true);
        return false;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể tham gia phòng.");
        return false;
      }
      await refreshToday();
      router.refresh();
      return true;
    } finally {
      setBusyAction(null);
    }
  }

  function requireMembershipOrPopup(
    intent: "join" | "manual" | "upload" | { type: "vote"; nominationId: string; currentlyVoted: boolean },
  ): boolean {
    if (isMember) return true;
    if (!data.isAuthenticated) {
      setPendingAfterAuth(intent);
      setAuthModalOpen(true);
      return false;
    }
    joinRoomDirectly().then((ok) => {
      if (!ok) return;
      if (intent === "manual") setManualOpen(true);
      if (intent === "upload") setUploadOpen(true);
      if (typeof intent === "object" && intent.type === "vote") {
        void handleToggleVote(intent.nominationId, intent.currentlyVoted, true);
      }
    });
    return false;
  }

  async function handleOpenPoll() {
    setBusyAction("open_poll");
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/polls`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể mở phiên mới.");
        return;
      }
      trackEvent("poll_opened");
      await refreshToday();
    } catch {
      setErrorMessage("Mất kết nối. Vui lòng thử lại.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleNominateManual(input: {
    manualName: string;
    manualAddress: string;
    category: PlaceCategory;
  }) {
    if (!activePollDetail) return;
    setErrorMessage(null);
    const res = await fetch(
      `/api/groups/${groupId}/polls/${activePollDetail.poll.id}/nominations`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "manual",
          manualName: input.manualName,
          manualAddress: input.manualAddress || null,
          category: input.category,
        }),
      },
    );
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error?.message || "Không thể thêm địa điểm vào phòng.");
    }
    trackEvent("place_nominated", { source: "manual", category: input.category });
    setData((prev) => ({ ...prev, pollDetail: json.pollDetail }));
  }

  async function handleToggleVote(
    nominationId: string,
    currentlyVoted: boolean,
    bypassMemberCheck = false,
  ) {
    if (!activePollDetail || activePollDetail.isReadOnly) return;
    if (!bypassMemberCheck && !isMember) {
      requireMembershipOrPopup({ type: "vote", nominationId, currentlyVoted });
      return;
    }
    if (pendingVoteIds[nominationId]) return;

    const nextSelected = !currentlyVoted;
    setErrorMessage(null);
    setPendingVoteIds((prev) => ({ ...prev, [nominationId]: true }));

    setData((prev) => {
      if (!prev.pollDetail) return prev;
      const updatedNoms = prev.pollDetail.nominations.map((n) => {
        if (n.id !== nominationId) return n;
        const delta = nextSelected ? 1 : -1;
        return {
          ...n,
          votedByMe: nextSelected,
          voteCount: Math.max(0, n.voteCount + delta),
        };
      });
      return {
        ...prev,
        pollDetail: {
          ...prev.pollDetail,
          nominations: updatedNoms,
        },
      };
    });

    try {
      const res = await fetch(
        `/api/groups/${groupId}/polls/${activePollDetail.poll.id}/votes`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nominationId, selected: nextSelected }),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể ghi nhận phiếu bầu.");
        await refreshToday();
        return;
      }
      trackEvent("vote_toggled", { selected: nextSelected });
      setData((prev) => ({ ...prev, pollDetail: json.pollDetail }));
    } catch {
      setErrorMessage("Mạng chập chờn, đang đồng bộ lại phiếu từ máy chủ...");
      await refreshToday();
    } finally {
      setPendingVoteIds((prev) => {
        const next = { ...prev };
        delete next[nominationId];
        return next;
      });
    }
  }

  async function handleFinalize(manualNomId?: string) {
    if (!activePollDetail) return;
    setBusyAction("finalize");
    setErrorMessage(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/polls/${activePollDetail.poll.id}/finalize`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            manualNominationId: manualNomId || null,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể chốt địa điểm.");
        return;
      }
      setConfirmFinalizeOpen(false);
      trackEvent("poll_finalized", { manual: Boolean(manualNomId) });
      setData((prev) => ({ ...prev, pollDetail: json.pollDetail }));
    } catch {
      setErrorMessage("Mất kết nối khi chốt địa điểm. Vui lòng thử lại.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmVisit() {
    if (!activePollDetail) return;
    setBusyAction("visited");
    setErrorMessage(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/polls/${activePollDetail.poll.id}/visited`,
        { method: "POST" },
      );
      const json = await res.json();
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể xác nhận đã ghé.");
        return;
      }
      await refreshToday();
    } catch {
      setErrorMessage("Mất kết nối. Vui lòng thử lại.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeletePhoto(photoId: string) {
    const res = await fetch(`/api/groups/${groupId}/photos/${photoId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMessage(json.error?.message || "Không thể xóa ảnh.");
      return;
    }
    await refreshToday();
  }

  const nominations = activePollDetail?.nominations ?? [];
  const status = activePollDetail?.poll.status ?? "none";

  return (
    <div className="space-y-5">
      <PollHeaderCard
        groupId={groupId}
        data={data}
        status={status}
        dateLabel={dateLabel}
        historicalPoll={historicalPoll}
        activePollDetail={activePollDetail}
        canPostPhotoNow={canPostPhotoNow}
        onOpenManual={() => {
          if (requireMembershipOrPopup("manual")) {
            setManualOpen(true);
          }
        }}
        onOpenUpload={() => {
          if (requireMembershipOrPopup("upload")) {
            setUploadOpen(true);
          }
        }}
      />

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Way B: Chặn người chưa tham gia xem chi tiết bình chọn */}
      {!isMember && (
        <section className="rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-lg font-bold">Tham gia phòng để bình chọn quán</h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Địa điểm hẹn, danh sách đề xuất quán và ảnh bên trong chỉ mở sau khi bạn tham gia
              phòng.
            </p>
          </div>
          {!data.isExpired && (
            <button
              type="button"
              disabled={busyAction === "join"}
              onClick={() => requireMembershipOrPopup("join")}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{busyAction === "join" ? "Đang tham gia..." : "Tham gia phòng ngay"}</span>
            </button>
          )}
        </section>
      )}

      {/* Chưa có phiên hoạt động */}
      {isMember && !activePollDetail && (
        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]">
            <Utensils className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-lg font-bold">Phòng chưa có hoạt động mới</h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              {isOwner
                ? "Mở hoạt động 24h để mọi người đề xuất địa điểm, bình chọn và đăng ảnh check-in."
                : "Chủ phòng chưa mở bình chọn mới."}
            </p>
          </div>
          {isOwner && !data.isExpired && (
            <button
              type="button"
              disabled={busyAction === "open_poll"}
              onClick={handleOpenPoll}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{busyAction === "open_poll" ? "Đang mở..." : "Mở hoạt động mới"}</span>
            </button>
          )}
        </section>
      )}

      {activePollDetail && status === "finalized" && activePollDetail.winningNomination && (
        <FinalizedPlaceCard
          pollDetail={activePollDetail}
          winningNomination={activePollDetail.winningNomination}
          nominations={nominations}
          isOwner={isOwner}
          canPostPhotoNow={canPostPhotoNow}
          busyAction={busyAction}
          onConfirmVisit={() => void handleConfirmVisit()}
          onOpenUpload={() => {
            if (requireMembershipOrPopup("upload")) {
              setUploadOpen(true);
            }
          }}
        />
      )}

      {activePollDetail && status !== "finalized" && (
        <NominationListSection
          groupId={groupId}
          pollDetail={activePollDetail}
          displayDate={displayDate}
          isOwner={isOwner}
          busyAction={busyAction}
          pendingVoteIds={pendingVoteIds}
          manualWinnerId={manualWinnerId}
          onChangeManualWinnerId={setManualWinnerId}
          confirmFinalizeOpen={confirmFinalizeOpen}
          onSetConfirmFinalizeOpen={setConfirmFinalizeOpen}
          onOpenManual={() => {
            if (requireMembershipOrPopup("manual")) {
              setManualOpen(true);
            }
          }}
          onToggleVote={(nomId, voted) => void handleToggleVote(nomId, voted)}
          onFinalize={(manualId) => void handleFinalize(manualId)}
        />
      )}

      {activePollDetail && historicalPoll && (
        <PollPhotoGrid
          groupId={groupId}
          photos={activePollDetail.photos}
          canPostPhotoNow={canPostPhotoNow}
          onOpenUpload={() => {
            if (requireMembershipOrPopup("upload")) {
              setUploadOpen(true);
            }
          }}
          onSelectPhotoIndex={setLightboxIndex}
        />
      )}

      {activePollDetail && !historicalPoll && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Camera className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span className="text-sm font-semibold text-[var(--ink-primary)]">
              Album ảnh của phòng ({data.totalPhotoCount ?? activePollDetail.photos.length})
            </span>
          </div>
          <Link
            href={`/groups/${groupId}/today`}
            className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
          >
            Xem &amp; tương tác trong tab Phòng &amp; Ảnh →
          </Link>
        </section>
      )}

      <ManualPlaceModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onSubmit={handleNominateManual}
      />

      {activePollDetail && (
        <PhotoUploadSheet
          open={uploadOpen}
          groupId={groupId}
          pollId={activePollDetail.poll.id}
          placeName={activePollDetail.winningNomination?.place.displayName || data.group.name}
          defaultLocationLabel={
            activePollDetail.winningNomination?.place.displayName || data.group.meetingLabel
          }
          defaultLat={activePollDetail.winningNomination?.place.lat ?? data.group.meetingLat}
          defaultLng={activePollDetail.winningNomination?.place.lng ?? data.group.meetingLng}
          onClose={() => setUploadOpen(false)}
          onUploaded={() => {
            void refreshToday();
          }}
        />
      )}

      {activePollDetail && (
        <PhotoLightbox
          photos={activePollDetail.photos}
          activeIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
          onDelete={handleDeletePhoto}
        />
      )}

      <AuthModal
        open={authModalOpen}
        title="Đăng nhập để tham gia phòng"
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAfterAuth(null);
        }}
        onBeforeOAuth={() => {
          if (pendingAfterAuth) {
            savePendingAuthAction({ type: "vote_action", groupId, intent: pendingAfterAuth });
          }
        }}
        onSuccess={async () => {
          const action = pendingAfterAuth;
          setPendingAfterAuth(null);
          const joined = await joinRoomDirectly();
          if (!joined) return;
          if (action === "manual") setManualOpen(true);
          if (action === "upload") setUploadOpen(true);
          if (action && typeof action === "object" && action.type === "vote") {
            await handleToggleVote(action.nominationId, action.currentlyVoted, true);
          }
        }}
      />
    </div>
  );
}

