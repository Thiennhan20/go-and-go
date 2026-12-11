import { LobbyClient } from "@/components/lobby/LobbyClient";
import { getPageRepository } from "@/lib/data";
import { isR2Configured, isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const repo = getPageRepository();
  const [rooms, profile] = await Promise.all([
    repo.listLobbyRooms().catch(() => []),
    repo.getCurrentProfile().catch(() => null),
  ]);

  return (
    <LobbyClient
      initialRooms={rooms}
      initialProfile={profile}
      supabaseConfigured={isSupabaseConfigured()}
      r2Configured={isR2Configured()}
    />
  );
}
