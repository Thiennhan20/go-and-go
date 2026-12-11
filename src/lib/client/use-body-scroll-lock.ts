"use client";

import { useEffect } from "react";

let lockCount = 0;
let previousOverflow: string | null = null;

/**
 * Khóa cuộn nền khi mở modal / lightbox trên mobile (hỗ trợ mở chồng nhiều lớp).
 */
export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked || typeof document === "undefined") return;

    if (lockCount === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    lockCount += 1;

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        document.body.style.overflow = previousOverflow ?? "";
        previousOverflow = null;
      }
    };
  }, [locked]);
}

