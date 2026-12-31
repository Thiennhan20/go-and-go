import { RouteLoadingIndicator } from "@/components/shell/Skeletons";
import { BrandMark } from "@/components/ui/BrandMark";

export default function InviteLoading() {
  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-10 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark />
          <span className="text-lg font-bold">Đi Đâu Đây</span>
        </div>

        <RouteLoadingIndicator minHeightClass="py-12" label="Đang kiểm tra lời mời…" />
      </div>
    </div>
  );
}
