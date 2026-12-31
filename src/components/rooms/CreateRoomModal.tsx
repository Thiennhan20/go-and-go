"use client";

import {
  Camera,
  ChevronDown,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  KeyRound,
  Lock,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LocationPickerField } from "@/components/location/LocationPickerField";
import { LiveCameraCapture } from "@/components/photos/LiveCameraCapture";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { trackEvent } from "@/lib/analytics/client";
import {
  type CompressedPhotoResult,
  compressPhotoInBrowser,
  isLikelyImageFile,
} from "@/lib/client/image-compress";
import {
  IMAGE_ONLY_ACCEPT,
  isHeicFile,
  MAX_RAW_IMAGE_CLIENT_BYTES,
} from "@/lib/client/media-file-core";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { Group, RoomVisibility } from "@/lib/domain/types";
import {
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
} from "@/lib/security/room-password";

interface CreateRoomModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (group: Group) => void;
}

export function CreateRoomModal({ open, onClose, onCreated }: CreateRoomModalProps) {
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const preparedCoverRef = useRef<{
    file: File;
    promise: Promise<CompressedPhotoResult>;
  } | null>(null);

  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<RoomVisibility>("public");
  const [roomPassword, setRoomPassword] = useState("");
  const [showRoomPassword, setShowRoomPassword] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const [meetingLabel, setMeetingLabel] = useState("");
  const [meetingCoords, setMeetingCoords] = useState<{
    lat: number | null;
    lng: number | null;
  }>({ lat: null, lng: null });

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverPreviewFailed, setCoverPreviewFailed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    };
  }, [coverPreviewUrl]);

  useEffect(() => {
    if (!open) {
      setName("");
      setVisibility("public");
      setRoomPassword("");
      setShowRoomPassword(false);
      setOptionsOpen(false);
      setMeetingLabel("");
      setMeetingCoords({ lat: null, lng: null });
      setError(null);
      setSubmitting(false);
      preparedCoverRef.current = null;
      setCoverFile(null);
      setCoverPreviewFailed(false);
      setCoverPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }, [open]);

  useBodyScrollLock(open);

  if (!open) return null;

  const hasCoords = meetingCoords.lat != null && meetingCoords.lng != null;
  const hasLocation = Boolean(meetingLabel.trim() || hasCoords);

  const summaryParts = [
    visibility === "private" ? "Riêng tư" : "Công khai",
    name.trim() ? `Tên: ${name.trim()}` : "Tên tự động",
    ...(hasLocation ? ["Có vị trí"] : []),
  ];

  function handleSelectCover(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!isLikelyImageFile(file)) {
      setError("Vui lòng chọn tệp ảnh hợp lệ (JPG, PNG, WebP, GIF, AVIF, BMP hoặc HEIC).");
      return;
    }
    if (file.size > MAX_RAW_IMAGE_CLIENT_BYTES) {
      setError("Ảnh bìa gốc quá lớn (tối đa 30 MB trước khi nén).");
      return;
    }
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setCoverFile(file);
    setCoverPreviewFailed(false);
    setCoverPreviewUrl(URL.createObjectURL(file));

    const compressPromise = compressPhotoInBrowser(file, "cover", {
      maxSide: 1280,
      quality: 0.85,
    });
    preparedCoverRef.current = { file, promise: compressPromise };

    // Nếu trình duyệt (ví dụ Chrome Windows) chưa render được ảnh HEIC raw,
    // cập nhật ảnh xem trước ngay khi chuyển đổi sang JPEG xong.
    if (isHeicFile(file)) {
      void compressPromise
        .then((prepared) => {
          if (preparedCoverRef.current?.file !== file) return;
          setCoverPreviewFailed(false);
          setCoverPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(prepared.file);
          });
        })
        .catch(() => {
          // Lỗi sẽ được hiển thị khi người dùng bấm submit
        });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!coverFile) {
      setError("Vui lòng chụp hoặc chọn ảnh bìa phòng trước khi mở phòng.");
      return;
    }
    if (visibility === "private") {
      const trimmedPw = roomPassword.trim();
      if (
        trimmedPw.length < ROOM_PASSWORD_MIN_LENGTH ||
        trimmedPw.length > ROOM_PASSWORD_MAX_LENGTH
      ) {
        setOptionsOpen(true);
        setError(
          `Phòng riêng tư cần đặt mật khẩu từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`,
        );
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      const prepared =
        preparedCoverRef.current?.file === coverFile
          ? await preparedCoverRef.current.promise
          : await compressPhotoInBrowser(coverFile, "cover", {
              maxSide: 1280,
              quality: 0.85,
            });

      const formData = new FormData();
      if (name.trim()) {
        formData.append("name", name.trim());
      }
      formData.append("visibility", visibility);
      if (meetingCoords.lat != null && meetingCoords.lng != null) {
        formData.append("meetingLat", String(meetingCoords.lat));
        formData.append("meetingLng", String(meetingCoords.lng));
      }
      if (meetingLabel.trim()) {
        formData.append("meetingLabel", meetingLabel.trim());
      }
      if (visibility === "private" && roomPassword.trim()) {
        formData.append("roomPassword", roomPassword.trim());
      }
      formData.append("cover", prepared.file);

      const res = await fetch("/api/groups", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Không thể tạo phòng mới.");
        return;
      }
      trackEvent("room_created", { visibility });
      onCreated(data.group);
      onClose();
    } catch {
      setError("Lỗi kết nối khi tạo phòng.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <ModalFrame
        titleId="create-room-title"
        size="lg"
        onClose={onClose}
        disableDismiss={submitting}
      >
        <header className="modal-header items-center border-b border-[var(--border-paper)] pb-3">
          <div className="min-w-0">
            <h2 id="create-room-title" className="text-lg font-bold text-[var(--ink-primary)]">
              Mở phòng mới
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
              Chụp hoặc chọn 1 ảnh bìa là mở phòng được ngay.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="modal-content flex-1 overflow-y-auto pt-4">
          <input
            ref={galleryInputRef}
            type="file"
            accept={IMAGE_ONLY_ACCEPT}
            className="sr-only"
            onChange={(e) => {
              handleSelectCover(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. Ảnh bìa phòng (bắt buộc) */}
            <div>
              {!coverPreviewUrl ? (
                <LiveCameraCapture
                  active={open && !coverPreviewUrl}
                  disabled={submitting}
                  onCapture={handleSelectCover}
                  onPickGallery={() => galleryInputRef.current?.click()}
                  galleryLabel="Thư viện"
                  captureLabel="Chụp ảnh bìa phòng"
                />
              ) : (
                <div className="relative overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-subtle)]">
                  {coverPreviewFailed ? (
                    <div className="flex h-56 w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-subtle)] text-center text-xs text-[var(--ink-secondary)]">
                      <ImagePlus className="h-6 w-6 text-[var(--accent-brick)]" aria-hidden="true" />
                      <span className="font-semibold">Đang chuyển đổi ảnh HEIC...</span>
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        Ảnh bìa sẽ tự hiển thị sau vài giây.
                      </span>
                    </div>
                  ) : (
                    <img
                      src={coverPreviewUrl}
                      alt="Xem trước ảnh bìa phòng"
                      onError={() => setCoverPreviewFailed(true)}
                      className="h-56 w-full object-cover"
                    />
                  )}
                  <div className="absolute right-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        preparedCoverRef.current = null;
                        setCoverFile(null);
                        setCoverPreviewUrl((prev) => {
                          if (prev) URL.revokeObjectURL(prev);
                          return null;
                        });
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-black/70 px-2.5 text-xs font-semibold text-white hover:bg-black/85 disabled:opacity-50"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Chụp lại</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => galleryInputRef.current?.click()}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-black/70 px-2.5 text-xs font-semibold text-white hover:bg-black/85 disabled:opacity-50"
                    >
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đổi ảnh</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        preparedCoverRef.current = null;
                        setCoverFile(null);
                        setCoverPreviewUrl((prev) => {
                          if (prev) URL.revokeObjectURL(prev);
                          return null;
                        });
                      }}
                      aria-label="Xóa ảnh bìa đã chọn"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-black/70 text-white hover:bg-[#b92b32] disabled:opacity-50"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Mục Tùy chỉnh thêm (mặc định thu gọn) */}
            <div className="overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)]">
              <button
                type="button"
                aria-expanded={optionsOpen}
                onClick={() => setOptionsOpen((prev) => !prev)}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-[var(--bg-paper)]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <SlidersHorizontal
                    className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-[var(--ink-primary)]">
                    Tùy chỉnh thêm
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                  <span className="truncate">{summaryParts.join(" · ")}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      optionsOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </button>

              {optionsOpen && (
                <div className="space-y-4 border-t border-[var(--border-paper)] bg-[var(--bg-paper)]/50 p-3.5">
                  <div>
                    <label
                      htmlFor="room-name"
                      className="block text-xs font-semibold text-[var(--ink-primary)]"
                    >
                      Tên phòng (không bắt buộc)
                    </label>
                    <input
                      id="room-name"
                      type="text"
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Để trống sẽ tự đặt tên phòng"
                      className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-base sm:text-sm"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-[var(--ink-primary)]">
                      Chế độ hiển thị
                    </span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={visibility === "public"}
                        onClick={() => setVisibility("public")}
                        className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                          visibility === "public"
                            ? "border-[var(--status-finalized)] bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                            : "border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Công khai</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={visibility === "private"}
                        onClick={() => setVisibility("private")}
                        className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                          visibility === "private"
                            ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                            : "border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]"
                        }`}
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Riêng tư</span>
                      </button>
                    </div>
                  </div>

                  {visibility === "private" && (
                    <div className="space-y-1.5 rounded-xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)]/25 p-3">
                      <label
                        htmlFor="room-password"
                        className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                        <span>
                          Mật khẩu phòng <span className="text-[var(--accent-brick)]">*</span>
                        </span>
                      </label>
                      <div className="relative">
                        <input
                          id="room-password"
                          type={showRoomPassword ? "text" : "password"}
                          required
                          minLength={ROOM_PASSWORD_MIN_LENGTH}
                          maxLength={ROOM_PASSWORD_MAX_LENGTH}
                          value={roomPassword}
                          onChange={(e) => setRoomPassword(e.target.value)}
                          placeholder={`Từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự`}
                          className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pr-11 pl-3 text-base sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRoomPassword((prev) => !prev)}
                          aria-label={showRoomPassword ? "Ẩn mật khẩu phòng" : "Hiện mật khẩu phòng"}
                          aria-pressed={showRoomPassword}
                          className="absolute right-0.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                        >
                          {showRoomPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <LocationPickerField
                    title="Vị trí phòng (không bắt buộc)"
                    openSignal={optionsOpen}
                    autoLocateOnOpen={false}
                    allowClear
                    disabled={submitting}
                    value={{
                      label: meetingLabel,
                      lat: meetingCoords.lat,
                      lng: meetingCoords.lng,
                    }}
                    onChange={(next) => {
                      setMeetingLabel(next.label);
                      setMeetingCoords({ lat: next.lat, lng: next.lng });
                    }}
                  />
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]"
              >
                {error}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting || !coverFile}
                className="min-h-11 flex-1 rounded-xl bg-[var(--accent-brick-solid)] text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
              >
                {submitting ? "Đang mở phòng..." : "Mở phòng"}
              </button>
            </div>
          </form>
        </div>
      </ModalFrame>
    </>
  );
}
