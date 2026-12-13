"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import type { Profile } from "@/lib/domain/types";

export interface MainProfileContextValue {
  profile: Profile | null;
  hydrated: boolean;
  setProfile: (profile: Profile | null) => void;
  hydrateFromServer?: (profile: Profile | null) => void;
}

export const MainProfileContext = createContext<MainProfileContextValue>({
  profile: null,
  hydrated: true,
  setProfile: () => {},
});

export function useMainProfile() {
  return useContext(MainProfileContext);
}

function serializeProfileKey(profile: Profile | null): string {
  if (!profile) return "null";
  return `${profile.id}|${profile.displayName}|${profile.avatarUrl ?? ""}|${profile.authProvider ?? ""}`;
}

export function MainProfileHydrator({ initialProfile }: { initialProfile: Profile | null }) {
  const { setProfile, hydrateFromServer } = useContext(MainProfileContext);
  const prevKeyRef = useRef<string | null>(null);
  const nextKey = serializeProfileKey(initialProfile);

  useEffect(() => {
    if (prevKeyRef.current === nextKey) return;
    prevKeyRef.current = nextKey;
    if (hydrateFromServer) {
      hydrateFromServer(initialProfile);
    } else {
      setProfile(initialProfile);
    }
  }, [nextKey, initialProfile, hydrateFromServer, setProfile]);

  return null;
}

