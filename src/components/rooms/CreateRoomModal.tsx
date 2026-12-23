"use client";

import {
  Camera,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  KeyRound,
  Lock,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LocationPickerField } from "@/components/location/LocationPickerField";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { trackEvent } from "@/lib/analytics/client";
import {
  type CompressedPhotoResult,
  compressPhotoInBrowser,
  isLikelyImageFile,
} from "@/lib/client/image-compress";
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
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const preparedCoverRef = useRef<{
    file: File;
    promise: Promise<CompressedPhotoResult>;
  } | null>(null);

  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<RoomVisibility>("public");
  const [roomPassword, setRoomPassword] = useState("");
  const [showRoomPassword, setShowRoomPassword] = useState(false);
  const [description, setDescription] = useState("");
  const [meetingLabel, setMeetingLabel] = useState("");
  const [meetingCoords, setMeetingCoords] = useState<{
    lat: number | null;
    lng: number | null;
  }>({ lat: null, lng: null });

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);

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
      setDescription("");
      setError(null);
      setSubmitting(false);
      setMeetingLabel("");
      setMeetingCoords({ lat: null, lng: null });
      setRoomPassword("");
      setShowRoomPassword(false);
      preparedCoverRef.current = null;
      setCoverFile(null);
      setCoverPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }, [open]);

  useBodyScrollLock(open);

  if (!open) return null;

  function handleSelectCover(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!isLikelyImageFile(file)) {
      setError("Vui lòng chọn tệp ảnh hợp lệ (JPEG, PNG, WebP hoặc HEIC).");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("Ảnh bìa gốc quá lớn (tối đa 15 MB trước khi nén).");
      return;
    }
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setCoverFile(file);
    setCoverPreviewUrl(URL.createObjectURL(file));
    preparedCoverRef.current = {
      file,
      promise: compressPhotoInBrowser(file, "cover", {
        maxSide: 1280,
        quality: 0.85,
      }),
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Vui lòng nhập tên phòng hoặc tiêu đề buổi hẹn.");
      return;
    }
    if (visibility === "private") {
      const trimmedPw = roomPassword.trim();
      if (
        trimmedPw.length < ROOM_PASSWORD_MIN_LENGTH ||
        trimmedPw.length > ROOM_PASSWORD_MAX_LENGTH
      ) {
        setError(
          `Phòng riêng tư cần đặt mật khẩu từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`,
        );
        return;
      }
    }
    if (!coverFile) {
      setError("Vui lòng chọn hoặc chụp ảnh bìa trước khi tạo phòng.");
      return;
    }
    if (meetingCoords.lat == null && !meetingLabel.trim()) {
      setError("Vui lòng lấy vị trí GPS, chọn trên bản đồ hoặc nhập địa điểm buổi hẹn.");
      return;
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
      formData.append("name", name.trim());
      formData.append("visibility", visibility);
      if (description.trim()) {
        formData.append("description", description.trim());
      }
      if (meetingLabel.trim()) {
        formData.append("meetingLabel", meetingLabel.trim());
      }
      if (meetingCoords.lat != null && meetingCoords.lng != null) {
        formData.append("meetingLat", String(meetingCoords.lat));
        formData.append("meetingLng", String(meetingCoords.lng));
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
      setName("");
      setRoomPassword("");
      setShowRoomPassword(false);
      setDescription("");
      setMeetingLabel("");
      setMeetingCoords({ lat: null, lng: null });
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
    <ModalFrame
      titleId="create-room-title"
      size="lg"
      onClose={onClose}
      disableDismiss={submitting}
    >
      <header className="modal-header items-center border-b border-[var(--border-paper)] pb-3">
        <div className="min-w-0">
          <h2 id="create-room-title" className="text-lg font-bold text-[var(--ink-primary)]">
            Tạo phòng mới (24 giờ)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
            Thêm ảnh bìa và vị trí hiện tại để mọi người nhìn thấy kèo và tham gia cùng bạn.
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
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            handleSelectCover(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            handleSelectCover(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <span className="block text-sm font-semibold text-[var(--ink-primary)]">
              Ảnh bìa phòng <span className="text-[var(--accent-brick)]">*</span>
            </span>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Ảnh bìa hiện công khai trên sảnh chờ. Địa điểm &amp; ảnh bên trong chỉ mở cho thành viên đã tham gia.
            </p>

            {!coverPreviewUrl ? (
              <div className="mt-2 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-paper)] p-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <Camera className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
                  <span>Chụp ảnh bìa</span>
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-paper)] p-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <ImagePlus className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
                  <span>Chọn từ thư viện</span>
                </button>
              </div>
            ) : (
              <div className="relative mt-2 overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-subtle)]">
                <img
                  src={coverPreviewUrl}
                  alt="Xem trước ảnh bìa phòng"
                  className="h-44 w-full object-cover"
                />
                <div className="absolute right-2 top-2 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => cameraInputRef.current?.click()}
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

          <div>
            <label
              htmlFor="room-name"
              className="block text-sm font-semibold text-[var(--ink-primary)]"
            >
              Tên phòng / Kèo hôm nay <span className="text-[var(--accent-brick)]">*</span>
            </label>
            <input
              id="room-name"
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Cà phê tối Hồ Con Rùa, Trưa đi ăn bún..."
              className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-base sm:text-sm"
            />
          </div>

          <div>
            <span className="block text-sm font-semibold text-[var(--ink-primary)]">
              Chế độ hiển thị
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={visibility === "public"}
                onClick={() => setVisibility("public")}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors ${
                  visibility === "public"
                    ? "border-[var(--status-finalized)] bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                    : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]"
                }`}
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
                <span>Công khai</span>
              </button>
              <button
                type="button"
                aria-pressed={visibility === "private"}
                onClick={() => setVisibility("private")}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors ${
                  visibility === "private"
                    ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                    : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]"
                }`}
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Riêng tư</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              {visibility === "public"
                ? "Ai cũng thấy thẻ phòng trên sảnh và bấm Tham gia để xem vị trí cùng album ảnh."
                : "Phòng vẫn hiển thị ảnh bìa, mô tả và người tạo trên sảnh; người khác cần mật khẩu phòng hoặc link mời để vào."}
            </p>
          </div>

          {visibility === "private" && (
            <div className="rounded-xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)]/25 p-3 space-y-1.5">
              <label
                htmlFor="room-password"
                className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]"
              >
                <KeyRound className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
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
                  className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pr-12 pl-3 text-base sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowRoomPassword((prev) => !prev)}
                  aria-label={showRoomPassword ? "Ẩn mật khẩu phòng" : "Hiện mật khẩu phòng"}
                  aria-pressed={showRoomPassword}
                  className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  {showRoomPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="text-xs text-[var(--ink-secondary)]">
                Chỉ người có mật khẩu này (hoặc link mời) mới mở xem được vị trí và ảnh bên trong.
              </p>
            </div>
          )}

          <LocationPickerField
            title="Vị trí buổi hẹn"
            required
            openSignal={open}
            autoLocateOnOpen
            disabled={submitting}
            value={{
              label: meetingLabel,
              lat: meetingCoords.lat,
              lng: meetingCoords.lng,
            }}
            onChange={(next) => {
              setMeetingLabel(next.label);
              setMeetingCoords({ lat: next.lat, lng: next.lng });
              setError(null);
            }}
          />

          <div>
            <label
              htmlFor="room-description"
              className="block text-sm font-semibold text-[var(--ink-primary)]"
            >
              Lời rủ rê ngắn (không bắt buộc)
            </label>
            <textarea
              id="room-description"
              rows={2}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ai rảnh ghé qua uống trà sữa nói chuyện cho vui..."
              className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-base sm:text-sm"
            />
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
              disabled={submitting}
              className="min-h-11 flex-1 rounded-xl bg-[var(--accent-brick-solid)] text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              {submitting ? "Đang tạo phòng..." : "Mở phòng 24h"}
            </button>
          </div>
        </form>
      </div>
    </ModalFrame>
  );
}
