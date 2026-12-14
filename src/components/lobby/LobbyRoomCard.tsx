"use client";

import {
  Camera,
  Clock,
  Eye,
  Heart,
  KeyRound,
  Lock,
  MapPin,
  MessageCircle,
  Users,
} from "lucide-react";
import Link from "next/link";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { formatRemaining24h } from "@/lib/domain/session-types";
import type { LobbyRoomCard as LobbyRoomCardData } from "@/lib/domain/types";

interface LobbyRoomCardProps {
  room: LobbyRoomCardData;
  index: number;
  joiningId: string | null;
  onJoinClick: (room: LobbyRoomCardData) => void;
}

export function LobbyRoomCard({
  room,
  index,
  joiningId,
  onJoinClick,
}: LobbyRoomCardProps) {
  const remaining = formatRemaining24h(room.group.expiresAt);
  const isPrivate = room.group.visibility === "private";

  return (
    <li className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]">
      {isPrivate && !room.isMember ? (
        <button
          type="button"
          onClick={() => onJoinClick(room)}
          className="block w-full overflow-hidden bg-[var(--bg-subtle)] text-left"
          aria-label={`Mở khóa phòng ${room.group.name}`}
        >
          <img
            src={room.group.coverImageUrl || "/images/room-cover-fallback.jpg"}
            alt={`Ảnh bìa phòng ${room.group.name}`}
            loading={index < 2 ? "eager" : "lazy"}
            decoding="async"
            onError={(e) => {
              if (e.currentTarget.dataset.fallbackApplied === "1") return;
              e.currentTarget.dataset.fallbackApplied = "1";
              e.currentTarget.src = "/images/room-cover-fallback.jpg";
            }}
            className="h-44 w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
          />
        </button>
      ) : (
        <Link href={`/groups/${room.group.id}/today`} className="block overflow-hidden bg-[var(--bg-subtle)]">
          <img
            src={room.group.coverImageUrl || "/images/room-cover-fallback.jpg"}
            alt={`Ảnh bìa phòng ${room.group.name}`}
            loading={index < 2 ? "eager" : "lazy"}
            decoding="async"
            onError={(e) => {
              if (e.currentTarget.dataset.fallbackApplied === "1") return;
              e.currentTarget.dataset.fallbackApplied = "1";
              e.currentTarget.src = "/images/room-cover-fallback.jpg";
            }}
            className="h-44 w-full object-cover transition-transform duration-200 hover:scale-[1.02]"
          />
        </Link>
      )}

      <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <RoomBadges
              visibility={room.group.visibility}
              sessionType={room.group.sessionType}
            />

            <span
              className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                remaining.expired ? "text-[var(--ink-muted)]" : "text-[var(--accent-brick)]"
              }`}
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{remaining.label}</span>
            </span>
          </div>

          <h2 className="text-lg font-bold leading-snug text-[var(--ink-primary)]">
            {room.group.name}
          </h2>

          {room.group.description && (
            <p className="line-clamp-2 text-sm text-[var(--ink-secondary)]">
              {room.group.description}
            </p>
          )}

          <div className="space-y-1.5 text-xs text-[var(--ink-secondary)]">
            {room.isMember ? (
              <p className="flex items-start gap-1.5">
                <MapPin
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-brick)]"
                  aria-hidden="true"
                />
                <span>{room.group.meetingLabel || "Đã tham gia phòng"}</span>
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-[var(--ink-muted)]">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isPrivate
                    ? "Nhập mật khẩu để xem địa điểm & ảnh bên trong"
                    : "Tham gia để xem địa điểm & ảnh bên trong"}
                </span>
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--ink-muted)] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <UserAvatar name={room.creatorName} avatarUrl={room.creatorAvatarUrl} size="sm" />
                <span>{room.creatorName}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {room.memberCount} người
              </span>
              <span className="inline-flex items-center gap-1">
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                {room.photoCount} ảnh
              </span>
              <span className="inline-flex items-center gap-1">
                <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                {room.likeCount}
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                {room.commentCount}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-[var(--border-paper)] pt-3">
          {!isPrivate || room.isMember ? (
            <>
              <Link
                href={`/groups/${room.group.id}/today`}
                className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                <span>{room.isMember ? "Vào phòng" : "Xem phòng"}</span>
              </Link>
              {!room.isMember && !room.isExpired && (
                <button
                  type="button"
                  disabled={joiningId === room.group.id}
                  onClick={() => onJoinClick(room)}
                  className="inline-flex min-h-10 flex-1 items-center justify-center rounded-xl bg-[var(--accent-brick)] px-3 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
                >
                  {joiningId === room.group.id ? "Đang vào..." : "Tham gia"}
                </button>
              )}
            </>
          ) : room.isExpired ? (
            <span className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-3 text-xs font-semibold text-[var(--ink-muted)]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Phòng riêng tư · Đã hết hạn</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onJoinClick(room)}
              className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-3 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>Nhập mật khẩu để vào</span>
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

