"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export interface SelectMenuOption {
  value: string;
  label: string;
}

interface SelectMenuProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  className?: string;
  menuAlign?: "left" | "right";
  disabled?: boolean;
}

export function SelectMenu({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  className = "",
  menuAlign = "left",
  disabled = false,
}: SelectMenuProps) {
  const generatedId = useId();
  const triggerId = id || generatedId;
  const listboxId = `${triggerId}-listbox`;

  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const scrollPendingRef = useRef(false);

  const selectedOption = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;

    function handleOutsidePointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleEscape, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleEscape, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !scrollPendingRef.current) return;
    scrollPendingRef.current = false;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex]);

  function openMenu() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpward(spaceBelow < 240 && rect.top > 240);
    } else {
      setOpenUpward(false);
    }
    const idx = Math.max(
      0,
      options.findIndex((o) => o.value === value),
    );
    scrollPendingRef.current = true;
    setHighlightedIndex(idx);
    setOpen(true);
  }

  function selectByIndex(index: number) {
    const chosen = options[index];
    if (!chosen) return;
    onChange(chosen.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled || options.length === 0) return;

    if (e.key === "Tab" && open) {
      setOpen(false);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        scrollPendingRef.current = true;
        setHighlightedIndex((prev) => (prev + 1) % options.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        scrollPendingRef.current = true;
        setHighlightedIndex((prev) => (prev - 1 + options.length) % options.length);
      }
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      scrollPendingRef.current = true;
      setHighlightedIndex(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      scrollPendingRef.current = true;
      setHighlightedIndex(options.length - 1);
    } else if ((e.key === "Enter" || e.key === " ") && open) {
      e.preventDefault();
      selectByIndex(highlightedIndex);
    }
  }

  return (
    <div
      ref={rootRef}
      className={`relative ${className}`}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open ? `${listboxId}-opt-${highlightedIndex}` : undefined}
        onClick={() => !disabled && (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border bg-[var(--bg-surface)] px-3.5 text-sm font-semibold text-[var(--ink-primary)] tabular-nums transition-colors hover:bg-[var(--bg-paper)] disabled:cursor-not-allowed disabled:opacity-60 ${
          open ? "border-[var(--accent-brick)]" : "border-[var(--border-strong)]"
        }`}
      >
        <span className="truncate">{selectedOption?.label ?? ""}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--ink-secondary)] transition-transform duration-150 ${
            open ? "rotate-180 text-[var(--accent-brick)]" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && !disabled && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute z-40 max-h-72 min-w-full w-max max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-1.5 shadow-lg ${
            openUpward ? "bottom-full mb-1.5" : "top-full mt-1.5"
          } ${menuAlign === "right" ? "right-0" : "left-0"}`}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightedIndex;
            return (
              <li
                key={opt.value}
                id={`${listboxId}-opt-${idx}`}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightedIndex(idx)}
                onClick={() => selectByIndex(idx)}
                className={`flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm tabular-nums transition-colors ${
                  isSelected
                    ? "bg-[var(--accent-brick-soft)] font-semibold text-[var(--accent-brick)]"
                    : isHighlighted
                      ? "bg-[var(--bg-subtle)] font-medium text-[var(--ink-primary)]"
                      : "font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check
                    className="h-4 w-4 shrink-0 text-[var(--accent-brick)]"
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
