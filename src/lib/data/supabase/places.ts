import { buildGoogleMapsPlaceUrl } from "../../domain/places-categories";
import type { GroupPlace, HydratedPlace } from "../../domain/types";
import { getPlaceDetailsBatch } from "../../google/places-server";
import { AppError, type CreatePlaceInput } from "../repository";
import type { SupabaseRepoContext } from "./context";
import { type DbPlaceRow, mapPlace, mapRpcError } from "./mappers";

export async function hydratePlaces(places: GroupPlace[]): Promise<Map<string, HydratedPlace>> {
  const googleIds = places
    .filter((p) => p.source === "google" && p.googlePlaceId)
    .map((p) => p.googlePlaceId!);
  const googleMap = await getPlaceDetailsBatch(googleIds);
  const out = new Map<string, HydratedPlace>();

  for (const p of places) {
    if (p.source === "google" && p.googlePlaceId) {
      const g = googleMap.get(p.googlePlaceId);
      const name = g?.name ?? `Quán Google (${p.googlePlaceId.slice(0, 8)}…)`;
      const address = g?.address ?? null;
      out.set(p.id, {
        ...p,
        displayName: name,
        displayAddress: address,
        lat: g?.lat ?? p.lat,
        lng: g?.lng ?? p.lng,
        category: g?.category ?? p.category,
        googleMapsUrl: buildGoogleMapsPlaceUrl({
          googlePlaceId: p.googlePlaceId,
          name,
          address,
        }),
        attributions: g?.attributions ?? [],
        googleHydrated: Boolean(g),
      });
    } else {
      const name = p.manualName ?? "Địa điểm chưa đặt tên";
      const address = p.manualAddress ?? null;
      out.set(p.id, {
        ...p,
        displayName: name,
        displayAddress: address,
        googleMapsUrl: buildGoogleMapsPlaceUrl({
          name,
          address,
          lat: p.lat,
          lng: p.lng,
        }),
      });
    }
  }
  return out;
}

export async function listGroupPlaces(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<HydratedPlace[]> {
  const { supabase, isMember } = await ctx.getReadableGroupContext(groupId);
  if (!isMember) return [];
  const { data, error } = await supabase
    .from("group_places")
    .select("*")
    .eq("group_id", groupId)
    .order("created_at", { ascending: false });
  if (error) throw mapRpcError(error);
  const places = ((data ?? []) as DbPlaceRow[]).map(mapPlace);
  const hydrated = await hydratePlaces(places);
  return places.map((p) => hydrated.get(p.id)!);
}

export async function createOrGetPlace(
  ctx: SupabaseRepoContext,
  groupId: string,
  input: CreatePlaceInput,
): Promise<GroupPlace> {
  const { supabase, userId } = await ctx.requireMemberRole(groupId);
  if (input.source === "google") {
    const googleId = input.googlePlaceId?.trim();
    if (!googleId) {
      throw new AppError("INVALID_PLACE", "Thiếu Place ID của Google.", 400);
    }
    const { data: existing } = await supabase
      .from("group_places")
      .select("*")
      .eq("group_id", groupId)
      .eq("google_place_id", googleId)
      .maybeSingle();
    if (existing) return mapPlace(existing as DbPlaceRow);

    const { data, error } = await supabase
      .from("group_places")
      .insert({
        group_id: groupId,
        source: "google",
        google_place_id: googleId,
        category: input.category,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        created_by: userId,
      })
      .select("*")
      .single();
    if (error) throw mapRpcError(error);
    return mapPlace(data as DbPlaceRow);
  }

  const manualName = input.manualName?.trim() || "";
  if (!manualName) {
    throw new AppError("INVALID_PLACE_NAME", "Vui lòng nhập tên địa điểm.", 400);
  }
  const { data, error } = await supabase
    .from("group_places")
    .insert({
      group_id: groupId,
      source: "manual",
      manual_name: manualName,
      manual_address: input.manualAddress?.trim() || null,
      category: input.category,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      created_by: userId,
    })
    .select("*")
    .single();
  if (error) throw mapRpcError(error);
  return mapPlace(data as DbPlaceRow);
}

