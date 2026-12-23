"use client";

import { Check, Copy, Download, X } from "lucide-react";
import { useMemo, useState } from "react";
import { encode } from "uqr";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";

interface QrCodeModalProps {
  open: boolean;
  onClose: () => void;
  url: string;
  roomName?: string;
}

function copyFallback(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function QrCodeModal({ open, onClose, url, roomName }: QrCodeModalProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useBodyScrollLock(open);

  const qr = useMemo(() => {
    if (!open || !url) return null;
    return encode(url, { ecc: "M", border: 2 });
  }, [open, url]);

  const pathData = useMemo(() => {
    if (!qr) return "";
    const parts: string[] = [];
    for (let y = 0; y < qr.size; y++) {
      const row = qr.data[y];
      for (let x = 0; x < qr.size; x++) {
        if (row[x]) {
          parts.push(`M${x},${y}h1v1h-1z`);
        }
      }
    }
    return parts.join("");
  }, [qr]);

  if (!open || !qr) return null;

  async function handleCopy() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      ok = copyFallback(url);
    }
    if (ok) {
      setCopyError(null);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopyError("Không thể sao chép tự động. Vui lòng giữ link để sao chép.");
    }
  }

  function handleDownloadPng() {
    if (!qr) return;
    const scale = 12;
    const canvas = document.createElement("canvas");
    canvas.width = qr.size * scale;
    canvas.height = qr.size * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#18181b";
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (qr.data[y][x]) {
          ctx.fillRect(x * scale, y * scale, scale, scale);
        }
      }
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const slug = (roomName || "di-dau-day")
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, "-")
        .replace(/^-|-$/g, "");
      a.href = objectUrl;
      a.download = `qr-${slug || "phong"}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    }, "image/png");
  }

  return (
    <ModalFrame titleId="qr-modal-title" size="md" onClose={onClose}>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
        <div className="min-w-0">
          <h2 id="qr-modal-title" className="truncate text-lg font-bold text-[var(--ink-primary)]">
            Mã QR mời bạn bè
          </h2>
          {roomName && (
            <p className="truncate text-xs text-[var(--ink-secondary)]">{roomName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 text-center">
        <div className="mx-auto inline-block max-w-full rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
          <svg
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            className="aspect-square w-full max-w-56 sm:max-w-64"
            shapeRendering="crispEdges"
            role="img"
            aria-label={`Mã QR mời vào phòng ${roomName || "Đi Đâu Đây"}`}
          >
            <rect width={qr.size} height={qr.size} fill="#ffffff" />
            <path d={pathData} fill="#18181b" />
          </svg>
        </div>

        <p className="text-xs text-[var(--ink-secondary)]">
          Đưa mã này cho bạn bè ngồi cùng bàn quét bằng camera hoặc Zalo để vào phòng ngay.
        </p>

        {copyError && (
          <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
            {copyError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Tải ảnh QR</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-[var(--status-finalized)]" aria-hidden="true" />
                <span>Đã sao chép</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Sao chép link</span>
              </>
            )}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}
