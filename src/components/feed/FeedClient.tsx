"use client";

import { ArrowRight, Camera, ExternalLink, Heart, MapPin } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PhotoLightbox } from "@/components/photos/PhotoLightbox";
import { SignedPhotoImage } from "@/components/photos/SignedPhotoImage";
import { MainShell } from "@/components/shell/MainShell";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { getSessionLabel } from "@/lib/domain/session-types";
import { formatVietnamDateLabel, formatVietnamTime } from "@/lib/domain/timezone";
import type { Profile, PublicPhotoFeedItem } from "@/lib/domain/types";

interface FeedClientProps {
  initialItems: PublicPhotoFeedItem[];
  initialProfile: Profile | null;
}

export function FeedClient({ initialItems, initialProfile }: FeedClientProps) {
  const [items, setItems] = useState<PublicPhotoFeedItem[]>(initialItems);
  const [profile, setProfile] = useState<Profile | null>(initialProfile);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const allPhotos = items.map((i) => i.photo);

  async function handleDeletePhoto(photoId: string) {
    const target = items.find((i) => i.photo.id === photoId);
    if (!target) return;
    const res = await fetch(`/api/groups/${target.groupId}/photos/${photoId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setItems((prev) => prev.filter((i) => i.photo.id !== photoId));
    }
  }

  async function handleToggleLike(photoId: string) {
    const target = items.find((i) => i.photo.id === photoId);
    if (!target) return;
    setItems((prev) =>
      prev.map((it) =>
        it.photo.id === photoId
          ? {
              ...it,
              photo: {
                ...it.photo,
                likedByMe: !it.photo.likedByMe,
                likeCount: Math.max(0, it.photo.likeCount + (it.photo.likedByMe ? -1 : 1)),
              },
            }
          : it,
      ),
    );
    const res = await fetch(`/api/groups/${target.groupId}/photos/${photoId}/like`, {
      method: "POST",
    });
    if (res.ok) {
      const json = (await res.json()) as { liked?: boolean; likeCount?: number };
      setItems((prev) =>
        prev.map((it) =>
          it.photo.id === photoId
            ? {
                ...it,
                photo: {
                  ...it.photo,
                  likedByMe: Boolean(json.liked),
                  likeCount: Number(json.likeCount ?? 0),
                },
              }
            : it,
        ),
      );
    }
  }

  return (
    <MainShell profile={profile} onProfileChanged={setProfile}>
      <div className="space-y-5">
        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <h1 className="text-2xl font-bold tracking-[-0.02em]">Ảnh vui chơi & định vị</h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Khoảnh khắc ăn uống, cà phê và tụ tập kèm địa điểm được chia sẻ từ các phòng công khai.
          </p>
        </section>

        {items.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
            <Camera className="mx-auto h-8 w-8 text-[var(--ink-muted)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Chưa có ảnh nào từ các phòng bạn tham gia</h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Hãy tham gia hoặc tạo một phòng ở sảnh chờ để mở khóa album ảnh, thả tim và đăng ảnh check-in.
            </p>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white"
            >
              <span>Xem sảnh phòng chờ</span>
            </Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item, idx) => (
              <article
                key={item.photo.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className="group block w-full overflow-hidden text-left"
                >
                  <SignedPhotoImage
                    groupId={item.groupId}
                    photoId={item.photo.id}
                    initialUrl={item.photo.thumbnailUrl || item.photo.signedUrl}
                    fallbackUrl={item.photo.signedUrl}
                    alt={item.photo.caption || `Ảnh từ ${item.groupName}`}
                    className="h-52 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                </button>

                <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                        <UserAvatar
                          name={item.photo.uploadedByName}
                          avatarUrl={item.photo.uploadedByAvatarUrl}
                          size="sm"
                        />
                        <span className="truncate">{item.photo.uploadedByName}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {formatVietnamTime(item.photo.createdAt)} ·{" "}
                        {formatVietnamDateLabel(item.pollDate)}
                      </span>
                    </div>

                    {item.photo.caption && (
                      <p className="text-sm text-[var(--ink-primary)]">{item.photo.caption}</p>
                    )}

                    {item.photo.locationLabel && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[var(--status-finalized)]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{item.photo.locationLabel}</span>
                        {item.photo.googleMapsUrl && (
                          <a
                            href={item.photo.googleMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 underline"
                          >
                            <span>Bản đồ</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-paper)] pt-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-semibold text-[var(--ink-secondary)]">
                        {getSessionLabel(item.sessionType)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(item.photo.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold transition-colors ${
                          item.photo.likedByMe
                            ? "bg-rose-500/15 text-rose-500"
                            : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${item.photo.likedByMe ? "fill-current" : ""}`}
                          aria-hidden="true"
                        />
                        <span className="tabular-nums">{item.photo.likeCount}</span>
                      </button>
                    </div>
                    <Link
                      href={`/groups/${item.groupId}/today`}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--accent-brick)] hover:underline"
                    >
                      <span className="max-w-[160px] truncate">{item.groupName}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <PhotoLightbox
        photos={allPhotos}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
        onDelete={handleDeletePhoto}
        onToggleLike={handleToggleLike}
      />
    </MainShell>
  );
}
