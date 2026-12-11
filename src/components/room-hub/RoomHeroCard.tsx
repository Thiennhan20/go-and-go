"use client";

import { Camera, Clock, Globe, Lock, Users } from "lucide-react";
import { formatRemaining24h, getSessionLabel } from "@/lib/domain/session-types";
import type { TodayPollPayload } from "@/lib/domain/types";

interface RoomHeroCardProps {
  data: TodayPollPayload;
}

export function RoomHeroCard({ data }: RoomHeroCardProps) {
  const remaining = formatRemaining24h(data.group.expiresAt);
  const isPrivate = data.group.visibility === "private";

  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]">
      <div className="relative h-56 w-full bg-[var(--bg-subtle)] sm:h-72">
        <img
          src={data.group.coverImageUrl || "/images/room-cover-fallback.jpg"}
          alt={`Ảnh bìa phòng ${data.group.name}`}
          decoding="async"
          onError={(e) => {
            if (e.currentTarget.dataset.fallbackApplied === "1") return;
            e.currentTarget.dataset.fallbackApplied = "1";
            e.currentTarget.src = "/images/room-cover-fallback.jpg";
          }}
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent p-4 text-white">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 backdrop-blur-xs">
              {isPrivate ? (
                <Lock className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Globe className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{isPrivate ? "Riêng tư" : "Công khai"}</span>
            </span>
            <span className="rounded-full bg-white/20 px-2.5 py-1 backdrop-blur-xs">
              {getSessionLabel(data.group.sessionType)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 tabular-nums backdrop-blur-xs">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>{remaining.label}</span>
            </span>
          </div>
        </div>
      </div>

      <div className="p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
              {data.group.name}
            </h1>
            {data.group.description && (
              <p className="text-sm text-[var(--ink-secondary)]">{data.group.description}</p>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-paper)] px-3 py-1.5">
              <Users className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
              {data.memberCount} thành viên
            </span>
            {data.isMember && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-paper)] px-3 py-1.5">
                <Camera className="h-3.5 w-3.5 text-[var(--status-finalized)]" aria-hidden="true" />
                {data.photos.length} ảnh
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

