"use client";

import { createContext, useContext } from "react";
import type { Profile } from "@/lib/domain/types";

export const AuthProfileContext = createContext<((profile: Profile) => void) | null>(null);

export function useAuthProfileUpdater() {
  return useContext(AuthProfileContext);
}

