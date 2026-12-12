"use client";

import { MapPin } from "lucide-react";
import Link from "next/link";
import { SignedPhotoImage } from "@/components/photos/SignedPhotoImage";
import type { LunchPhoto } from "@/lib/domain/types";

interface PollPhotoGridProps {
  groupId: string;
  photos: LunchPhoto[];
  canPostPhotoNow: boolean;
  onOpenUpload: () => void;
  onSelectPhotoIndex: (idx: number) => void;
}

export function PollPhotoGrid({
  groupId,
  photos,
  canPostPhotoNow,
  onOpenUpload,
  onSelectPhotoIndex,
}: PollPhotoGridProps) {
  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold">Ảnh check-in &amp; định vị ({photos.length})</h3>
        <div className="flex items-center gap-3">
          {canPostPhotoNow && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
            >
              + Đăng ảnh mới
            </button>
          )}
          <Link
            href={`/groups/${groupId}/photos`}
            className="text-xs font-semibold text-[var(--ink-secondary)] hover:underline"
          >
            Xem toàn bộ album
          </Link>
        </div>
      </div>

      {photos.length === 0 ? (
        <p className="text-sm text-[var(--ink-secondary)]">
          Chưa có ảnh nào trong phòng. Thành viên có thể chụp và đăng ảnh kèm định vị bất kỳ lúc nào
          trong 24 giờ.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {photos.map((photo, idx) => (
            <div
              key={photo.id}
              className="overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
            >
              <button
                type="button"
                onClick={() => onSelectPhotoIndex(idx)}
                className="group block w-full text-left"
              >
                <SignedPhotoImage
                  groupId={groupId}
                  photoId={photo.id}
                  initialUrl={photo.thumbnailUrl || photo.signedUrl}
                  fallbackUrl={photo.signedUrl}
                  alt={photo.caption || `Ảnh của ${photo.uploadedByName}`}
                  className="h-44 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                />
              </button>
              <div className="p-3 space-y-1">
                <div className="truncate text-xs font-bold text-[var(--ink-primary)]">
                  {photo.uploadedByName}
                </div>
                {photo.caption && (
                  <p className="line-clamp-2 text-xs text-[var(--ink-secondary)]">
                    {photo.caption}
                  </p>
                )}
                {photo.locationLabel && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[var(--status-finalized)]">
                    <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{photo.locationLabel}</span>
                    {photo.googleMapsUrl && (
                      <a
                        href={photo.googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                      >
                        Bản đồ
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

