"use client";

import { ArrowLeft, Map as MapIcon, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { ManualAddressModal } from "@/components/location/ManualAddressModal";
import { ManualPlaceModal } from "@/components/places/ManualPlaceModal";
import { trackEvent } from "@/lib/analytics/client";
import {
  formatCoordsFallback,
  requestCurrentPosition,
  reverseGeocodeClient,
} from "@/lib/client/geolocation";
import type {
  ExplorePlaceResult,
  Group,
  GroupRole,
  HydratedPlace,
  PlaceCategory,
  PlacesSearchResponse,
  PollDetail,
} from "@/lib/domain/types";
import { ExplorePlaceLists } from "./ExplorePlaceLists";
import { ExploreSearchBar } from "./ExploreSearchBar";
import { GoogleMapPanel, type MapMarkerItem } from "./GoogleMapPanel";

interface ExploreClientProps {
  groupId: string;
  group: Group;
  myRole: GroupRole | null;
  isMember: boolean;
  isAuthenticated: boolean;
  googleMapsPublicKey: string;
  initialPollDetail: PollDetail | null;
  initialSavedPlaces: HydratedPlace[];
}

export function ExploreClient({
  groupId,
  group: initialGroup,
  myRole,
  isMember: initialIsMember,
  isAuthenticated: initialIsAuth,
  googleMapsPublicKey,
  initialPollDetail,
  initialSavedPlaces,
}: ExploreClientProps) {
  const [group, setGroup] = useState(initialGroup);
  const [pollDetail, setPollDetail] = useState(initialPollDetail);
  const [savedPlaces, setSavedPlaces] = useState(initialSavedPlaces);
  const [isMember, setIsMember] = useState(initialIsMember);
  const [isAuthenticated, setIsAuthenticated] = useState(initialIsAuth);

  const [mobileView, setMobileView] = useState<"list" | "map">("list");
  const [category, setCategory] = useState<PlaceCategory | "all">("all");
  const [radiusM, setRadiusM] = useState<number>(initialGroup.searchRadiusM || 1000);
  const [keyword, setKeyword] = useState("");
  const [searchCenter, setSearchCenter] = useState<{ lat: number; lng: number }>({
    lat: initialGroup.meetingLat ?? 10.7769,
    lng: initialGroup.meetingLng ?? 106.7009,
  });

  const [exploreResults, setExploreResults] = useState<ExplorePlaceResult[]>([]);
  const [searchStatus, setSearchStatus] = useState<PlacesSearchResponse["status"] | "idle">("idle");
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [nominatingKey, setNominatingKey] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualAddressOpen, setManualAddressOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const listItemRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const nominatedPlaceIds = useMemo(() => {
    const ids = new Set<string>();
    const googleIds = new Set<string>();
    for (const n of pollDetail?.nominations ?? []) {
      ids.add(n.placeId);
      if (n.place.googlePlaceId) {
        googleIds.add(n.place.googlePlaceId);
      }
    }
    return { ids, googleIds };
  }, [pollDetail]);

  const runPlacesSearch = useCallback(
    async (opts?: {
      lat?: number;
      lng?: number;
      query?: string;
      cat?: PlaceCategory | "all";
      rad?: number;
    }) => {
      const lat = opts?.lat ?? searchCenter.lat;
      const lng = opts?.lng ?? searchCenter.lng;
      const q = opts?.query !== undefined ? opts.query : keyword;
      const cat = opts?.cat ?? category;
      const rad = opts?.rad ?? radiusM;

      setSearching(true);
      setSearchNotice(null);
      try {
        const res = await fetch("/api/places/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId,
            query: q.trim() || undefined,
            lat,
            lng,
            radiusM: rad,
            category: cat,
          }),
        });
        const data = (await res.json()) as PlacesSearchResponse;
        setSearchStatus(data.status);
        setExploreResults(data.results || []);
        if (data.message) {
          setSearchNotice(data.message);
        }
      } catch {
        setSearchStatus("error");
        setSearchNotice("Không thể kết nối tìm kiếm quán. Bạn vẫn có thể thêm quán thủ công.");
      } finally {
        setSearching(false);
      }
    },
    [groupId, searchCenter.lat, searchCenter.lng, keyword, category, radiusM],
  );

  useEffect(() => {
    if (googleMapsPublicKey) {
      runPlacesSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function ensureMemberOrPopup(): Promise<boolean> {
    if (isMember) return true;
    if (!isAuthenticated) {
      setAuthOpen(true);
      return false;
    }
    const res = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
    if (res.ok) {
      setIsMember(true);
      return true;
    }
    const json = await res.json().catch(() => ({}));
    setActionMessage(json.error?.message || "Bạn cần tham gia phòng trước khi đề xuất.");
    return false;
  }

  function handleSelectFromMap(markerId: string) {
    setSelectedId(markerId);
    setMobileView("list");
    setTimeout(() => {
      const el = listItemRefs.current[markerId];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  }

  async function handleUseMyLocation() {
    setGeoMessage(null);
    const pos = await requestCurrentPosition();
    if (!pos.ok) {
      setGeoMessage(
        pos.reason === "unsupported"
          ? "Trình duyệt không hỗ trợ định vị. Bạn có thể chọn điểm trên bản đồ hoặc thêm quán thủ công."
          : "Không thể lấy quyền vị trí (bạn đã từ chối hoặc thiết bị tắt GPS). Bạn vẫn có thể chọn điểm hẹn trên bản đồ hoặc thêm quán thủ công.",
      );
      return;
    }

    const { lat, lng } = pos;
    setSearchCenter({ lat, lng });

    const resolvedLabel =
      (await reverseGeocodeClient(lat, lng)) || `Vị trí hiện tại (${formatCoordsFallback(lat, lng)})`;

    if (myRole === "owner") {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingLat: lat,
          meetingLng: lng,
          meetingLabel: resolvedLabel,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setGroup(json.group);
      }
    }
    setGeoMessage(`Đã lấy vị trí hiện tại (${resolvedLabel}) làm điểm tìm quán.`);
    await runPlacesSearch({ lat, lng });
  }

  async function handlePickMeetingPoint(lat: number, lng: number) {
    setPickMode(false);
    setSearchCenter({ lat, lng });
    const resolvedLabel =
      (await reverseGeocodeClient(lat, lng)) || `Điểm hẹn (${formatCoordsFallback(lat, lng)})`;
    if (myRole === "owner") {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingLat: lat,
          meetingLng: lng,
          meetingLabel: resolvedLabel,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setGroup(json.group);
      }
    }
    setGeoMessage(`Đã cập nhật điểm hẹn: ${resolvedLabel}. Bấm Tìm nếu muốn quét lại quán quanh điểm này.`);
  }

  async function handleSaveManualAddress({
    label,
    keepCoords,
  }: {
    label: string;
    keepCoords: boolean;
  }) {
    if (myRole !== "owner") return;
    const payload = keepCoords
      ? { meetingLabel: label }
      : { meetingLabel: label, meetingLat: null, meetingLng: null };
    const res = await fetch(`/api/groups/${groupId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const json = await res.json();
      setGroup(json.group);
      setGeoMessage(`Đã cập nhật địa chỉ điểm hẹn: ${label}`);
    } else {
      setGeoMessage("Chưa lưu được địa chỉ điểm hẹn. Vui lòng thử lại.");
    }
  }

  function handleRadiusChange(newRadius: number) {
    setRadiusM(newRadius);
    if (myRole === "owner") {
      fetch(`/api/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ searchRadiusM: newRadius }),
      }).catch(() => {});
    }
  }

  async function handleNominateGoogle(item: ExplorePlaceResult) {
    if (!(await ensureMemberOrPopup())) return;
    if (!pollDetail || pollDetail.isReadOnly) {
      setActionMessage("Phòng chưa có phiên đang mở để đề xuất địa điểm.");
      return;
    }
    setNominatingKey(item.googlePlaceId);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/${pollDetail.poll.id}/nominations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "google",
          googlePlaceId: item.googlePlaceId,
          category: item.category,
          lat: item.lat,
          lng: item.lng,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setActionMessage(json.error?.message || "Không thể đề xuất địa điểm này.");
        return;
      }
      setPollDetail(json.pollDetail);
      trackEvent("place_nominated", { source: "google", category: item.category });
      setActionMessage(`Đã đề xuất "${item.name}" vào phòng.`);
    } finally {
      setNominatingKey(null);
    }
  }

  async function handleNominateSaved(place: HydratedPlace) {
    if (!(await ensureMemberOrPopup())) return;
    if (!pollDetail || pollDetail.isReadOnly) {
      setActionMessage("Phòng chưa có phiên đang mở để đề xuất địa điểm.");
      return;
    }
    setNominatingKey(place.id);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/${pollDetail.poll.id}/nominations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          place.source === "google"
            ? {
                source: "google",
                googlePlaceId: place.googlePlaceId,
                category: place.category,
                lat: place.lat,
                lng: place.lng,
              }
            : {
                source: "manual",
                manualName: place.manualName,
                manualAddress: place.manualAddress,
                category: place.category,
                lat: place.lat,
                lng: place.lng,
              },
        ),
      });
      const json = await res.json();
      if (!res.ok) {
        setActionMessage(json.error?.message || "Không thể đề xuất địa điểm này.");
        return;
      }
      setPollDetail(json.pollDetail);
      trackEvent("place_nominated", { source: place.source, category: place.category });
      setActionMessage(`Đã đề xuất "${place.displayName}" vào phòng.`);
    } finally {
      setNominatingKey(null);
    }
  }

  async function handleCreateManualPlace(input: {
    manualName: string;
    manualAddress: string;
    category: PlaceCategory;
  }) {
    setActionMessage(null);
    if (pollDetail && !pollDetail.isReadOnly) {
      const res = await fetch(`/api/groups/${groupId}/polls/${pollDetail.poll.id}/nominations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "manual",
          manualName: input.manualName,
          manualAddress: input.manualAddress || null,
          category: input.category,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Không thể đề xuất địa điểm thủ công.");
      }
      setPollDetail(json.pollDetail);
      trackEvent("place_nominated", { source: "manual", category: input.category });
      setActionMessage(`Đã thêm và đề xuất "${input.manualName}" vào phòng.`);
    } else {
      const res = await fetch(`/api/groups/${groupId}/places`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "manual",
          manualName: input.manualName,
          manualAddress: input.manualAddress || null,
          category: input.category,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Không thể lưu địa điểm.");
      }
      setActionMessage(`Đã lưu địa điểm "${input.manualName}" vào danh sách phòng.`);
    }

    const placesRes = await fetch(`/api/groups/${groupId}/places`);
    if (placesRes.ok) {
      const pJson = await placesRes.json();
      setSavedPlaces(pJson.places || []);
    }
  }

  const filteredSavedPlaces = useMemo(() => {
    return savedPlaces.filter((p) => {
      if (category !== "all" && p.category !== category) return false;
      if (keyword.trim()) {
        const q = keyword.trim().toLowerCase();
        const hay = `${p.displayName} ${p.displayAddress || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [savedPlaces, category, keyword]);

  const mapMarkers: MapMarkerItem[] = useMemo(() => {
    if (exploreResults.length > 0) {
      return exploreResults.map((r) => ({
        id: r.googlePlaceId,
        name: r.name,
        lat: r.lat,
        lng: r.lng,
      }));
    }
    return filteredSavedPlaces
      .filter((p) => p.lat != null && p.lng != null)
      .map((p) => ({
        id: p.id,
        name: p.displayName,
        lat: p.lat!,
        lng: p.lng!,
      }));
  }, [exploreResults, filteredSavedPlaces]);

  const pollIsOpen = Boolean(pollDetail && !pollDetail.isReadOnly);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={`/groups/${groupId}/today`}
            className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-[var(--accent-brick)] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Quay lại hoạt động phòng</span>
          </Link>
          <h1 className="text-2xl font-bold tracking-[-0.02em]">Quán quanh đây</h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Điểm hẹn: {group.meetingLabel || "Chưa đặt tên điểm hẹn"} · Bán kính {radiusM} m
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            if (await ensureMemberOrPopup()) {
              setManualOpen(true);
            }
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Thêm quán thủ công</span>
        </button>
      </div>

      <ExploreSearchBar
        groupId={groupId}
        myRole={myRole}
        keyword={keyword}
        radiusM={radiusM}
        category={category}
        searching={searching}
        pickMode={pickMode}
        geoMessage={geoMessage}
        searchNotice={searchNotice}
        actionMessage={actionMessage}
        onKeywordChange={setKeyword}
        onRadiusChange={handleRadiusChange}
        onSelectCategory={(cat) => {
          setCategory(cat);
          void runPlacesSearch({ cat });
        }}
        onSubmitSearch={() => void runPlacesSearch()}
        onUseMyLocation={handleUseMyLocation}
        onTogglePickMode={() => {
          setPickMode((prev) => !prev);
          setMobileView("map");
        }}
        onOpenManualAddress={() => setManualAddressOpen(true)}
      />

      {/* Chuyển Danh sách / Bản đồ trên điện thoại */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-subtle)] p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileView("list")}
          className={`min-h-10 rounded-lg text-sm font-semibold ${
            mobileView === "list"
              ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
              : "text-[var(--ink-secondary)]"
          }`}
        >
          Danh sách
        </button>
        <button
          type="button"
          onClick={() => setMobileView("map")}
          className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold ${
            mobileView === "map"
              ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
              : "text-[var(--ink-secondary)]"
          }`}
        >
          <MapIcon className="h-4 w-4" aria-hidden="true" />
          <span>Bản đồ</span>
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className={`space-y-5 lg:col-span-6 ${mobileView === "map" ? "hidden lg:block" : ""}`}>
          <ExplorePlaceLists
            exploreResults={exploreResults}
            filteredSavedPlaces={filteredSavedPlaces}
            nominatedPlaceIds={nominatedPlaceIds}
            selectedId={selectedId}
            pollIsOpen={pollIsOpen}
            nominatingKey={nominatingKey}
            searchStatus={searchStatus}
            listItemRefs={listItemRefs}
            onNominateGoogle={(item) => void handleNominateGoogle(item)}
            onNominateSaved={(place) => void handleNominateSaved(place)}
          />
        </div>

        <div className={`lg:col-span-6 ${mobileView === "list" ? "hidden lg:block" : ""}`}>
          <div className="lg:sticky lg:top-24">
            <GoogleMapPanel
              apiKey={googleMapsPublicKey}
              centerLat={searchCenter.lat}
              centerLng={searchCenter.lng}
              radiusM={radiusM}
              markers={mapMarkers}
              selectedMarkerId={selectedId}
              pickMeetingPointMode={pickMode}
              onSelectMarker={handleSelectFromMap}
              onSearchArea={(lat, lng) => {
                setSearchCenter({ lat, lng });
                void runPlacesSearch({ lat, lng });
              }}
              onPickMeetingPoint={(lat, lng) => void handlePickMeetingPoint(lat, lng)}
            />
          </div>
        </div>
      </div>

      <ManualPlaceModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onSubmit={handleCreateManualPlace}
        submitLabel={pollIsOpen ? "Thêm và đề xuất vào kèo" : "Lưu quán vào phòng"}
      />

      <ManualAddressModal
        open={manualAddressOpen}
        title="Đổi địa chỉ điểm hẹn"
        initialLabel={group.meetingLabel || ""}
        hasCoords={group.meetingLat != null && group.meetingLng != null}
        onClose={() => setManualAddressOpen(false)}
        onSave={(input) => void handleSaveManualAddress(input)}
      />

      <AuthModal
        open={authOpen}
        title="Đăng nhập để tham gia phòng"
        onClose={() => setAuthOpen(false)}
        onSuccess={async () => {
          setIsAuthenticated(true);
          const joinRes = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
          if (joinRes.ok) {
            setIsMember(true);
            setManualOpen(true);
          }
        }}
      />
    </div>
  );
}

