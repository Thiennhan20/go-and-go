"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface ModalFrameProps {
  titleId: string;
  size?: "md" | "lg";
  zIndexClass?: string;
  onBackdropClick?: () => void;
  children: ReactNode;
}

export function ModalFrame({
  titleId,
  size = "md",
  zIndexClass = "z-50",
  onBackdropClick,
  children,
}: ModalFrameProps) {
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const overlay = overlayRef.current;
    const viewport = window.visualViewport;
    if (!overlay || !viewport) return;

    // The on-screen keyboard can shrink the visible area without resizing the page.
    const syncViewport = () => {
      overlay.style.top = `${viewport.offsetTop}px`;
      overlay.style.left = `${viewport.offsetLeft}px`;
      overlay.style.width = `${viewport.width}px`;
      overlay.style.height = `${viewport.height}px`;
    };

    syncViewport();
    viewport.addEventListener("resize", syncViewport);
    viewport.addEventListener("scroll", syncViewport);
    return () => {
      viewport.removeEventListener("resize", syncViewport);
      viewport.removeEventListener("scroll", syncViewport);
    };
  }, []);

  const maxWidth = size === "lg" ? "max-w-lg" : "max-w-md";

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onBackdropClick?.();
        }
      }}
      className={`modal-overlay fixed top-0 left-0 ${zIndexClass} flex h-dvh w-full items-center justify-center bg-black/50 [--modal-gap:0.75rem] sm:[--modal-gap:1rem]`}
    >
      <div className={`flex max-h-[min(92dvh,100%)] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] shadow-xl`}>
        {children}
      </div>
    </div>
  );
}
