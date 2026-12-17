import { CalendarClock, Sparkles, Wand2 } from "lucide-react";
import { notFound } from "next/navigation";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";
import { getSeasonDefinition, resolveScheduledSeason } from "@/lib/theme/seasonal";

export const dynamic = "force-dynamic";

export default async function AdminSeasonalPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  const currentSeasonId = resolveScheduledSeason();
  const seasonDef = getSeasonDefinition(currentSeasonId);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
          <h1 className="text-xl font-bold tracking-[-0.02em]">Hiệu ứng mùa lễ & AI Studio</h1>
        </div>
        <p className="text-sm text-[var(--ink-secondary)]">
          Nền tảng phân quyền Admin Dual-Key đã sẵn sàng. Giai đoạn kế tiếp sẽ gắn Gemini API Key để
          tự động lên prompt, tạo trước hiệu ứng theo lịch lễ Việt Nam và chat chỉnh trực tiếp tại
          đây.
        </p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <CalendarClock className="h-4 w-4 text-[var(--status-finalized)]" aria-hidden="true" />
            <span>Trạng thái mùa lễ hiện tại</span>
          </div>
          <div className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-4 space-y-1.5">
            <p className="text-base font-bold text-[var(--ink-primary)]">{seasonDef.name}</p>
            <p className="text-xs text-[var(--ink-secondary)]">
              Mã mùa đang áp dụng:{" "}
              <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5">{currentSeasonId}</code>
            </p>
            {seasonDef.splashSubtitle && (
              <p className="text-xs text-[var(--ink-muted)]">
                Thông điệp: &ldquo;{seasonDef.splashSubtitle}&rdquo;
              </p>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Wand2 className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Sắp tích hợp ở Giai đoạn 2</span>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
            <li>Lịch tự động các dịp lễ lớn (Tết Dương lịch, Tết Nguyên Đán, Valentine, 30/4, Trung Thu, Halloween, Giáng Sinh…).</li>
            <li>Tự động chạy trước `2–3 ngày` để Gemini tạo bản nháp sẵn sàng trước giờ giao mùa.</li>
            <li>Khung Chat trực tiếp cho Admin chỉnh sửa hiệu ứng, xem trước Sáng/Tối và rollback phiên bản.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

