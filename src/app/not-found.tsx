import { MapPinOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { NotFoundClient } from "@/components/shell/NotFoundClient";
import { ThemeControls } from "@/components/theme/ThemeControls";
import { BrandMark } from "@/components/ui/BrandMark";

export const metadata: Metadata = {
  title: "Không tìm thấy trang (404)",
};

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-paper)] text-[var(--ink-primary)]">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandMark className="h-9 w-9" />
          <span className="text-base font-bold tracking-[-0.02em]">Đi Đâu Đây</span>
        </Link>
        <ThemeControls />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-2">
        <section className="w-full max-w-xl overflow-hidden rounded-3xl border border-[var(--border-paper)] bg-[var(--bg-surface)] shadow-sm">
          {/* Minh họa bản đồ sổ hẹn kiểu giấy kem/tối */}
          <div
            className="relative overflow-hidden border-b border-[var(--border-paper)] bg-[var(--bg-subtle)]/70 px-6 py-8"
            style={{
              backgroundImage:
                "radial-gradient(circle, var(--border-strong) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            <div className="mx-auto max-w-sm">
              <svg
                viewBox="0 0 360 160"
                className="h-auto w-full overflow-visible"
                role="img"
                aria-label="Minh họa bản đồ đường cụt 404"
              >
                {/* Khối phố nền */}
                <rect
                  x="16"
                  y="16"
                  width="92"
                  height="48"
                  rx="12"
                  fill="var(--bg-surface)"
                  stroke="var(--border-paper)"
                  strokeWidth="1.5"
                />
                <rect
                  x="128"
                  y="14"
                  width="110"
                  height="38"
                  rx="12"
                  fill="var(--bg-surface)"
                  stroke="var(--border-paper)"
                  strokeWidth="1.5"
                />
                <rect
                  x="258"
                  y="24"
                  width="86"
                  height="54"
                  rx="12"
                  fill="var(--bg-surface)"
                  stroke="var(--border-paper)"
                  strokeWidth="1.5"
                />
                <rect
                  x="30"
                  y="98"
                  width="104"
                  height="46"
                  rx="12"
                  fill="var(--bg-surface)"
                  stroke="var(--border-paper)"
                  strokeWidth="1.5"
                />
                <rect
                  x="212"
                  y="102"
                  width="118"
                  height="42"
                  rx="12"
                  fill="var(--bg-surface)"
                  stroke="var(--border-paper)"
                  strokeWidth="1.5"
                />

                {/* Đường đi nét đứt quanh co */}
                <path
                  d="M 52 124 C 78 72, 134 114, 174 80 C 204 54, 240 82, 286 72"
                  fill="none"
                  stroke="var(--accent-brick)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="6 6"
                  opacity="0.7"
                />

                {/* Điểm xuất phát xanh lá */}
                <circle
                  cx="52"
                  cy="124"
                  r="10"
                  fill="var(--status-finalized-soft)"
                  stroke="var(--status-finalized)"
                  strokeWidth="2.5"
                />
                <circle cx="52" cy="124" r="4" fill="var(--status-finalized)" />

                {/* Ngã rẽ cụt + tem 404 */}
                <g transform="translate(152, 60)">
                  <rect
                    x="0"
                    y="0"
                    width="64"
                    height="28"
                    rx="9"
                    fill="var(--bg-surface)"
                    stroke="var(--border-strong)"
                    strokeWidth="1.5"
                  />
                  <text
                    x="32"
                    y="18"
                    textAnchor="middle"
                    fill="var(--ink-primary)"
                    fontSize="13"
                    fontWeight="800"
                    letterSpacing="0.06em"
                  >
                    404
                  </text>
                </g>

                {/* Ghim địa điểm nổi nhẹ */}
                <g transform="translate(286, 68)">
                  <ellipse cx="0" cy="16" rx="12" ry="4" fill="var(--ink-muted)" opacity="0.22" />
                  <g className="animate-pin-float">
                    <path
                      d="M0 -34 C-11 -34 -19 -26 -19 -15 C-19 -2 0 12 0 12 C0 12 19 -2 19 -15 C19 -26 11 -34 0 -34 Z"
                      fill="var(--accent-brick)"
                    />
                    <circle cx="0" cy="-16" r="7.5" fill="var(--bg-surface)" />
                    <text
                      x="0"
                      y="-12"
                      textAnchor="middle"
                      fill="var(--accent-brick)"
                      fontSize="10"
                      fontWeight="800"
                    >
                      ?
                    </text>
                  </g>
                </g>
              </svg>
            </div>
          </div>

          {/* Nội dung chính */}
          <div className="space-y-5 p-6 text-center sm:p-8">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-brick-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent-brick)]">
              <MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lỗi 404 · Không tìm thấy điểm hẹn</span>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-[-0.025em] sm:text-3xl">
                Hết đường rồi, quán này không ở đây!
              </h1>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--ink-secondary)]">
                Đường dẫn bạn mở có thể bị gõ nhầm, hoặc phòng hẹn 24 giờ này đã kết thúc.
              </p>
            </div>

            <NotFoundClient />
          </div>
        </section>
      </main>
    </div>
  );
}

