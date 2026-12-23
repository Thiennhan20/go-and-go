"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface ModalFrameProps {
  titleId: string;
  size?: "md" | "lg";
  zIndexClass?: string;
  onBackdropClick?: () => void;
  onClose?: () => void;
  disableDismiss?: boolean;
  children: ReactNode;
}

const openModalStack: symbol[] = [];

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export function ModalFrame({
  titleId,
  size = "md",
  zIndexClass = "z-50",
  onBackdropClick,
  onClose,
  disableDismiss = false,
  children,
}: ModalFrameProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const onBackdropRef = useRef(onBackdropClick);
  const disableDismissRef = useRef(disableDismiss);

  onCloseRef.current = onClose;
  onBackdropRef.current = onBackdropClick;
  disableDismissRef.current = disableDismiss;

  useEffect(() => {
    const overlay = overlayRef.current;
    const viewport = window.visualViewport;
    if (!overlay || !viewport) return;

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

  useEffect(() => {
    const id = Symbol("modal");
    openModalStack.push(id);
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      dialog.focus({ preventScroll: true });
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (openModalStack[openModalStack.length - 1] !== id) return;

      if (e.key === "Escape") {
        if (disableDismissRef.current) return;
        const dismiss = onCloseRef.current ?? onBackdropRef.current;
        if (dismiss) {
          e.preventDefault();
          dismiss();
        }
        return;
      }

      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          dialogRef.current.focus({ preventScroll: true });
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || active === dialogRef.current || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      const idx = openModalStack.lastIndexOf(id);
      if (idx !== -1) {
        openModalStack.splice(idx, 1);
      }
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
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
        if (e.target !== e.currentTarget || disableDismiss) return;
        const dismiss = onBackdropClick ?? onClose;
        dismiss?.();
      }}
      className={`modal-overlay fixed top-0 left-0 ${zIndexClass} flex h-dvh w-full items-center justify-center bg-black/50 [--modal-gap:0.75rem] sm:[--modal-gap:1rem]`}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`flex max-h-[min(92dvh,100%)] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] shadow-xl outline-none`}
      >
        {children}
      </div>
    </div>
  );
}
