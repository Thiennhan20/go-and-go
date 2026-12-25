import { getSupabaseServiceRoleKey } from "../env";

export type RoomSyncBroadcastEvent =
  | { kind: "photo_deleted"; photoId: string }
  | { kind: "photos_deleted"; photoIds: string[] }
  | { kind: "comment_deleted"; commentId: string }
  | { kind: "comments_deleted"; commentIds: string[] }
  | { kind: "photo_like_changed"; photoId: string; likeCount: number }
  | { kind: "room_deleted" }
  | { kind: "member_removed"; userId: string }
  | { kind: "owner_transferred"; newOwnerUserId: string }
  | { kind: "room_updated" };

/**
 * Gửi tín hiệu Realtime Broadcast nhẹ (chỉ chứa ID/loại sự kiện) từ server
 * để đồng bộ ngay cả soft-delete (UPDATE deleted_at không qua RLS SELECT),
 * rời/kick thành viên, đổi chủ phòng và xóa phòng.
 */
export async function broadcastRoomSyncEvent(
  groupId: string,
  event: RoomSyncBroadcastEvent,
): Promise<void> {
  if (!groupId) return;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = getSupabaseServiceRoleKey();
  if (!supabaseUrl || !serviceKey) return;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);
  try {
    const res = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            topic: `group-live-${groupId}`,
            event: "room_sync",
            payload: event,
          },
        ],
      }),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn("[REALTIME_BROADCAST_FAILED]", {
        groupId,
        kind: event.kind,
        status: res.status,
      });
    }
  } catch (err) {
    console.warn("[REALTIME_BROADCAST_ERROR]", {
      groupId,
      kind: event.kind,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    clearTimeout(timeout);
  }
}

