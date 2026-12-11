"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "./ThemeProvider";

export function ThemeControls() {
  const { mode, toggleMode, mounted } = useTheme();
  const isDark = mounted && mode === "dark";
  const label = isDark ? "Chuyển sang chế độ sáng" : "Chuyển sang chế độ tối";

  return (
    <button
      type="button"
      onClick={toggleMode}
      title={label}
      aria-label={label}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:h-10 sm:w-10"
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-[var(--season-gold)]" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 text-[var(--ink-secondary)]" aria-hidden="true" />
      )}
    </button>
  );
}

