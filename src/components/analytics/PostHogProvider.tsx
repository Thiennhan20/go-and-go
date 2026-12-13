"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { initAnalytics, trackPageview } from "@/lib/analytics/client";

interface PostHogProviderProps {
  initialKey: string;
  initialHost: string;
}

function PostHogPageviewTracker({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastTrackedRef = useRef<string | null>(null);
  const searchString = searchParams.toString();

  useEffect(() => {
    if (!enabled || !pathname) return;
    const key = `${pathname}?${searchString}`;
    if (lastTrackedRef.current === key) return;
    lastTrackedRef.current = key;
    trackPageview(pathname, searchString);
  }, [enabled, pathname, searchString]);

  return null;
}

export function PostHogProvider({ initialKey, initialHost }: PostHogProviderProps) {
  const hasKey = Boolean(initialKey || process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim());

  useEffect(() => {
    if (!hasKey) return;
    void initAnalytics(initialKey, initialHost);
  }, [hasKey, initialKey, initialHost]);

  if (!hasKey) return null;

  return (
    <Suspense fallback={null}>
      <PostHogPageviewTracker enabled={hasKey} />
    </Suspense>
  );
}

