"use client";

import { Film, ImageOff, Play, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatMediaDuration, isVideoMime } from "@/lib/domain/media";

interface SignedPhotoImageProps {
  groupId: string;
  photoId: string;
  initialUrl: string;
  fallbackUrl?: string;
  mediaType?: "image" | "video";
  durationSeconds?: number | null;
  mimeType?: string;
  alt: string;
  className?: string;
  onOpen?: () => void;
  openLabel?: string;
}

function extractHeightClass(className: string): string {
  const tokens = className.split(/\s+/);
  const heightTokens = tokens.filter((t) => /^(?:[a-z]+:)?h-/.test(t));
  return heightTokens.length > 0 ? heightTokens.join(" ") : "h-48";
}

export function SignedPhotoImage({
  groupId,
  photoId,
  initialUrl,
  fallbackUrl,
  mediaType = "image",
  durationSeconds = null,
  mimeType,
  alt,
  className = "h-48 w-full object-cover",
  onOpen,
  openLabel,
}: SignedPhotoImageProps) {
  const isVideo = mediaType === "video" || isVideoMime(mimeType);
  const isGif = !isVideo && mimeType?.toLowerCase() === "image/gif";
  const durationLabel = isVideo ? formatMediaDuration(durationSeconds) : null;

  const imgRef = useRef<HTMLImageElement>(null);
  const [src, setSrc] = useState(initialUrl);
  const [loading, setLoading] = useState(Boolean(initialUrl));
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    setSrc(initialUrl);
    setFailed(false);
    if (!initialUrl) {
      setLoading(false);
      return;
    }
    const img = imgRef.current;
    const alreadyReady =
      Boolean(img) && img!.src === initialUrl && img!.complete && img!.naturalWidth > 0;
    setLoading(!alreadyReady);
  }, [initialUrl]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoading(false);
    }
  }, [src]);

  async function handleRetry(e: React.MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    setRetrying(true);
    setFailed(false);
    setLoading(true);
    try {
      const res = await fetch(`/api/groups/${groupId}/photos/${photoId}/signed-url`);
      if (!res.ok) {
        setFailed(true);
        setLoading(false);
        return;
      }
      const data = (await res.json()) as { signedUrl?: string };
      if (data.signedUrl) {
        setSrc(data.signedUrl);
      } else {
        setFailed(true);
        setLoading(false);
      }
    } catch {
      setFailed(true);
      setLoading(false);
    } finally {
      setRetrying(false);
    }
  }

  if (isVideo && (!src || failed)) {
    const heightCls = extractHeightClass(className);
    const placeholder = (
      <div
        className={`relative flex ${heightCls} w-full flex-col items-center justify-center gap-2 bg-zinc-900 text-white`}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 backdrop-blur-sm transition-transform duration-200 group-hover:scale-105">
          <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold text-white/90 tabular-nums">
          <Film className="h-3 w-3" aria-hidden="true" />
          <span>{durationLabel || "Video"}</span>
        </span>
      </div>
    );
    if (onOpen) {
      return (
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel || alt}
          className="group block w-full overflow-hidden text-left"
        >
          {placeholder}
        </button>
      );
    }
    return placeholder;
  }

  if (failed) {
    const heightCls = extractHeightClass(className);
    return (
      <div
        className={`flex ${heightCls} w-full flex-col items-center justify-center gap-2 bg-[var(--bg-subtle)] p-4 text-center`}
      >
        <ImageOff className="h-6 w-6 text-[var(--ink-muted)]" aria-hidden="true" />
        <p className="text-xs font-medium text-[var(--ink-secondary)]">Không tải được ảnh</p>
        <button
          type="button"
          onClick={handleRetry}
          disabled={retrying}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-paper)] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />
          <span>{retrying ? "Đang tải..." : "Thử lại"}</span>
        </button>
      </div>
    );
  }

  const imageContent = (
    <div className="relative overflow-hidden bg-[var(--bg-subtle)]">
      {loading && (
        <div
          aria-hidden="true"
          className="absolute inset-0 motion-safe:animate-pulse bg-[var(--bg-subtle)]"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoading(false)}
        onError={() => {
          if (fallbackUrl && src !== fallbackUrl) {
            setSrc(fallbackUrl);
            return;
          }
          setLoading(false);
          setFailed(true);
        }}
        className={`${className} transition-opacity duration-200 ${loading ? "opacity-0" : "opacity-100"}`}
      />
      {isVideo && (
        <>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white shadow-md backdrop-blur-sm transition-transform duration-200 group-hover:scale-105">
              <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
            </span>
          </div>
          <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
            <Film className="h-3 w-3" aria-hidden="true" />
            <span>{durationLabel || "Video"}</span>
          </span>
        </>
      )}
      {isGif && (
        <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
          GIF
        </span>
      )}
    </div>
  );

  if (onOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={openLabel || alt}
        className="group block w-full overflow-hidden text-left"
      >
        {imageContent}
      </button>
    );
  }

  return imageContent;
}
