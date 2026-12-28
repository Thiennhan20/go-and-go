import type { RoomSyncBroadcastEvent } from "@/lib/supabase/realtime-broadcast";

export interface GroupRealtimeHandlers {
  onMembersChange: () => void;
  onPhotosChange?: () => void;
  onCommentsChange?: () => void;
  onRoomSyncEvent?: (event: RoomSyncBroadcastEvent) => void;
}

export function normalizeGroupRealtimeHandlers(
  refreshOrHandlers: (() => void) | GroupRealtimeHandlers,
): GroupRealtimeHandlers {
  if (typeof refreshOrHandlers === "function") {
    return {
      onMembersChange: refreshOrHandlers,
      onPhotosChange: refreshOrHandlers,
      onCommentsChange: refreshOrHandlers,
      onRoomSyncEvent: undefined,
    };
  }
  return {
    onMembersChange: refreshOrHandlers.onMembersChange,
    onPhotosChange: refreshOrHandlers.onPhotosChange ?? refreshOrHandlers.onMembersChange,
    onCommentsChange:
      refreshOrHandlers.onCommentsChange ?? refreshOrHandlers.onMembersChange,
    onRoomSyncEvent: refreshOrHandlers.onRoomSyncEvent,
  };
}

