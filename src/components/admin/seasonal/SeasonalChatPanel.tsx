"use client";

import { LoaderCircle, MessageSquare, Send } from "lucide-react";
import { useEffect, useRef } from "react";
import type { AdminSeasonalEventDetailDto } from "@/lib/data/seasonal";
import { CHAT_SUGGESTIONS } from "./seasonal-utils";

interface SeasonalChatPanelProps {
  messages: AdminSeasonalEventDetailDto["messages"];
  activeRevisionVersion: number | null;
  busyAction: string | null;
  geminiConfigured: boolean;
  chatInput: string;
  regenBannerOnChat: boolean;
  onChatInputChange: (val: string) => void;
  onRegenBannerChange: (val: boolean) => void;
  onSendChat: (e: React.FormEvent) => void;
}

export function SeasonalChatPanel({
  messages,
  activeRevisionVersion,
  busyAction,
  geminiConfigured,
  chatInput,
  regenBannerOnChat,
  onChatInputChange,
  onRegenBannerChange,
  onSendChat,
}: SeasonalChatPanelProps) {
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const isChatting = busyAction === "chat" || busyAction === "generate";

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, isChatting]);

  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
          <h3 className="text-base font-bold">Chat chỉnh sửa với Gemini (chỉ Admin)</h3>
        </div>
        {activeRevisionVersion !== null && (
          <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
            Đang sửa: v{activeRevisionVersion}
          </span>
        )}
      </div>

      <div
        ref={chatScrollRef}
        className="max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3"
      >
        {messages.length === 0 && busyAction !== "chat" ? (
          <p className="py-4 text-center text-xs text-[var(--ink-muted)]">
            Chưa có cuộc trao đổi nào. Nhắn yêu cầu tiếng Việt bên dưới để Gemini tinh chỉnh hiệu
            ứng, màu sắc, mật độ hoặc vẽ lại banner.
          </p>
        ) : (
          <>
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                    m.role === "user"
                      ? "bg-[var(--accent-brick-solid)] text-white"
                      : "border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-primary)]"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {busyAction === "chat" && (
              <div className="flex justify-start">
                <div
                  role="status"
                  className="inline-flex items-center gap-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--ink-secondary)]"
                >
                  <LoaderCircle
                    className="h-3.5 w-3.5 animate-spin text-[var(--accent-brick)]"
                    aria-hidden="true"
                  />
                  <span>Gemini đang tạo phiên bản mới…</span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {CHAT_SUGGESTIONS.map((tip) => (
          <button
            key={tip}
            type="button"
            onClick={() => onChatInputChange(tip)}
            className="min-h-8 rounded-full border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 py-1.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            {tip}
          </button>
        ))}
      </div>

      <form onSubmit={onSendChat} className="space-y-2.5">
        <label htmlFor="seasonal-chat-input" className="sr-only">
          Yêu cầu chỉnh sửa hiệu ứng mùa lễ gửi Gemini
        </label>
        <textarea
          id="seasonal-chat-input"
          rows={2}
          maxLength={600}
          value={chatInput}
          onChange={(e) => onChatInputChange(e.target.value)}
          placeholder="Ví dụ: Cho hoa mai nhỏ hơn, rơi chậm lại, đổi viền trên sang đỏ vàng ấm..."
          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              checked={regenBannerOnChat}
              onChange={(e) => onRegenBannerChange(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-brick)]"
            />
            Tạo lại cả ảnh banner AI trên R2
          </label>
          <button
            type="submit"
            disabled={busyAction === "chat" || !chatInput.trim() || !geminiConfigured}
            title={!geminiConfigured ? "Cần cấu hình GEMINI_API_KEY để sử dụng chat AI" : undefined}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-50"
          >
            {busyAction === "chat" ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            {busyAction === "chat" ? "Đang tạo bản mới…" : "Gửi yêu cầu"}
          </button>
        </div>
      </form>
    </section>
  );
}

