import type { User } from "@supabase/supabase-js";
import { cache } from "react";
import type { Group, GroupRole, Profile } from "../../domain/types";
import { getSiteUrl, isSupabaseConfigured } from "../../env";
import { createPresignedR2Url } from "../../storage/r2";
import { createSupabaseServerClient } from "../../supabase/server";
import { AppError } from "../repository";
import {
  AVATAR_URL_TTL,
  type DbGroupRow,
  mapGroup,
  mapRpcError,
  type ProfileMeta,
} from "./mappers";

export type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export class SupabaseRepoContext {
  ensureConfigured() {
    if (!isSupabaseConfigured()) {
      throw new AppError(
        "SUPABASE_NOT_CONFIGURED",
        "Chưa cấu hình NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_ANON_KEY trong .env.local.",
        503,
      );
    }
  }

  readonly readAuthContext = cache(async () => {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    return { supabase, user, error };
  });

  async requireUser() {
    this.ensureConfigured();
    const { supabase, user, error } = await this.readAuthContext();
    if (error || !user) {
      throw new AppError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.", 401);
    }
    if (!user.email_confirmed_at) {
      throw new AppError(
        "EMAIL_NOT_VERIFIED",
        "Tài khoản chưa xác nhận email kích hoạt. Vui lòng kiểm tra hộp thư.",
        403,
      );
    }
    return { supabase, user };
  }

  buildAuthCallbackUrl(nextPath?: string): string {
    const baseUrl = getSiteUrl().replace(/\/+$/, "");
    const callbackUrl = new URL("/auth/callback", `${baseUrl}/`);
    const trimmedNext = nextPath?.trim();
    if (
      trimmedNext &&
      trimmedNext.startsWith("/") &&
      !trimmedNext.startsWith("//") &&
      trimmedNext !== "/"
    ) {
      callbackUrl.searchParams.set("next", trimmedNext);
    }
    return callbackUrl.toString();
  }

  async loadAndSyncProfileForUser(
    supabase: SupabaseServerClient,
    user: User,
    fallbackEmail?: string,
  ): Promise<Profile> {
    const { data: profileRow } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    let displayName = (profileRow?.display_name as string | null) ?? "";
    const metaDisplayName =
      typeof user.user_metadata?.display_name === "string"
        ? user.user_metadata.display_name.trim()
        : "";

    if (!displayName.trim() && metaDisplayName) {
      const { data: synced } = await supabase
        .from("profiles")
        .upsert({
          id: user.id,
          email: user.email ?? fallbackEmail ?? "",
          display_name: metaDisplayName.slice(0, 50),
          updated_at: new Date().toISOString(),
        })
        .select("*")
        .maybeSingle();
      if (synced?.display_name) {
        displayName = synced.display_name;
      } else {
        displayName = metaDisplayName.slice(0, 50);
      }
    }

    const avatarKey = (profileRow?.avatar_key as string | null) ?? null;
    const avatarUrl = avatarKey ? await createPresignedR2Url(avatarKey, AVATAR_URL_TTL) : null;

    return {
      id: user.id,
      email: profileRow?.email ?? user.email ?? fallbackEmail ?? "",
      displayName,
      avatarUrl: avatarUrl || null,
      createdAt: profileRow?.created_at ?? new Date().toISOString(),
    };
  }

  async fetchProfileMetaMap(
    supabase: SupabaseServerClient,
    userIds: string[],
  ): Promise<Map<string, ProfileMeta>> {
    const map = new Map<string, ProfileMeta>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;

    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name, avatar_key")
      .in("id", unique);

    await Promise.all(
      (profiles ?? []).map(async (p) => {
        const avatarKey = (p.avatar_key as string | null) ?? null;
        const avatarUrl = avatarKey
          ? await createPresignedR2Url(avatarKey, AVATAR_URL_TTL)
          : null;
        map.set(p.id, {
          name: (p.display_name as string) || "Thành viên",
          avatarKey,
          avatarUrl: avatarUrl || null,
        });
      }),
    );

    return map;
  }

  readonly getReadableGroupContext = cache(async (groupId: string) => {
    this.ensureConfigured();
    const { supabase, user } = await this.readAuthContext();
    const [{ data: groupData, error: grpErr }, { data: membership }] = await Promise.all([
      supabase.from("groups").select("*").eq("id", groupId).maybeSingle(),
      user
        ? supabase
            .from("group_members")
            .select("role")
            .eq("group_id", groupId)
            .eq("user_id", user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (grpErr) throw mapRpcError(grpErr);
    if (!groupData) {
      throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
    }

    const group = mapGroup(groupData as DbGroupRow);
    const role = (membership?.role as GroupRole | undefined) ?? null;

    const isMember = role !== null;
    if (group.visibility === "private" && !isMember) {
      throw new AppError(
        "FORBIDDEN",
        "Đây là phòng riêng tư, bạn cần mở từ link mời để tham gia.",
        403,
      );
    }

    return { supabase, group, userId: user?.id ?? null, role, isMember };
  });

  async getGroupHeader(groupId: string): Promise<Pick<Group, "name" | "description">> {
    const { group } = await this.getReadableGroupContext(groupId);
    return { name: group.name, description: group.description };
  }

  async verifyPlacesAccess(groupId: string): Promise<{ userId: string }> {
    const { user } = await this.requireUser();
    await this.getReadableGroupContext(groupId);
    return { userId: user.id };
  }

  readonly expireStalePolls = cache(async (supabase: SupabaseServerClient, groupId: string) => {
    await supabase.rpc("rpc_expire_stale_polls", { p_group_id: groupId });
  });

  async requireMemberRole(groupId: string): Promise<{
    supabase: SupabaseServerClient;
    userId: string;
    role: GroupRole;
  }> {
    const { supabase, user } = await this.requireUser();
    const { data, error } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      throw mapRpcError(error);
    }
    if (!data) {
      throw new AppError(
        "FORBIDDEN",
        "Bạn chưa tham gia phòng này nên không có quyền thao tác.",
        403,
      );
    }
    return { supabase, userId: user.id, role: data.role as GroupRole };
  }
}

