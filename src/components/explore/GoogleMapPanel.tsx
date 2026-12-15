"use client";

import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LeafletMapCanvas } from "@/components/location/LeafletMapCanvas";

export interface MapMarkerItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface GoogleMapPanelProps {
  apiKey: string;
  centerLat: number;
  centerLng: number;
  radiusM: number;
  markers: MapMarkerItem[];
  selectedMarkerId: string | null;
  pickMeetingPointMode: boolean;
  onSelectMarker: (id: string) => void;
  onSearchArea: (lat: number, lng: number) => void;
  onPickMeetingPoint: (lat: number, lng: number) => void;
}

interface GoogleMapsGlobal {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => {
      addListener: (
        event: string,
        cb: (e?: { latLng?: { lat: () => number; lng: () => number } }) => void,
      ) => void;
      getCenter: () => { lat: () => number; lng: () => number } | null;
      panTo: (pos: { lat: number; lng: number }) => void;
    };
    Marker: new (opts: Record<string, unknown>) => {
      setMap: (map: unknown) => void;
      addListener: (event: string, cb: () => void) => void;
    };
    Circle: new (opts: Record<string, unknown>) => {
      setMap: (map: unknown) => void;
    };
  };
}

let googleScriptPromise: Promise<void> | null = null;

function loadGoogleMapsScript(apiKey: string): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("SSR"));
  const win = window as unknown as { google?: GoogleMapsGlobal };
  if (win.google?.maps?.Map) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;

  googleScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&language=vi&region=VN`;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Không thể tải Google Maps."));
    document.head.appendChild(script);
  });
  return googleScriptPromise;
}

export function GoogleMapPanel({
  apiKey,
  centerLat,
  centerLng,
  radiusM,
  markers,
  selectedMarkerId,
  pickMeetingPointMode,
  onSelectMarker,
  onSearchArea,
  onPickMeetingPoint,
}: GoogleMapPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<InstanceType<GoogleMapsGlobal["maps"]["Map"]> | null>(null);
  const markerInstancesRef = useRef<Array<InstanceType<GoogleMapsGlobal["maps"]["Marker"]>>>([]);
  const circleRef = useRef<InstanceType<GoogleMapsGlobal["maps"]["Circle"]> | null>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [draggedCenter, setDraggedCenter] = useState<{ lat: number; lng: number } | null>(null);

  const pickModeRef = useRef(pickMeetingPointMode);
  const onPickMeetingPointRef = useRef(onPickMeetingPoint);

  useEffect(() => {
    pickModeRef.current = pickMeetingPointMode;
  }, [pickMeetingPointMode]);

  useEffect(() => {
    onPickMeetingPointRef.current = onPickMeetingPoint;
  }, [onPickMeetingPoint]);

  useEffect(() => {
    if (!apiKey) return;
    let mounted = true;

    loadGoogleMapsScript(apiKey)
      .then(() => {
        if (!mounted || !containerRef.current) return;
        const win = window as unknown as { google?: GoogleMapsGlobal };
        if (!win.google?.maps?.Map) {
          setLoadFailed(true);
          return;
        }
        if (!mapRef.current) {
          const map = new win.google.maps.Map(containerRef.current, {
            center: { lat: centerLat, lng: centerLng },
            zoom: 15,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          });
          map.addListener("dragend", () => {
            const c = map.getCenter();
            if (c) {
              setDraggedCenter({ lat: c.lat(), lng: c.lng() });
            }
          });
          map.addListener("click", (evt) => {
            if (pickModeRef.current && evt?.latLng) {
              onPickMeetingPointRef.current(evt.latLng.lat(), evt.latLng.lng());
            }
          });
          mapRef.current = map;
        }
        setMapReady(true);
      })
      .catch(() => {
        if (mounted) setLoadFailed(true);
      });

    return () => {
      mounted = false;
    };
  }, [apiKey, centerLat, centerLng]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const win = window as unknown as { google?: GoogleMapsGlobal };
    if (!win.google?.maps) return;
    const map = mapRef.current;

    map.panTo({ lat: centerLat, lng: centerLng });

    if (circleRef.current) {
      circleRef.current.setMap(null);
    }
    circleRef.current = new win.google.maps.Circle({
      map,
      center: { lat: centerLat, lng: centerLng },
      radius: radiusM,
      strokeColor: "#C4492D",
      strokeOpacity: 0.45,
      strokeWeight: 1.5,
      fillColor: "#C4492D",
      fillOpacity: 0.08,
    });
  }, [mapReady, centerLat, centerLng, radiusM]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const win = window as unknown as { google?: GoogleMapsGlobal };
    if (!win.google?.maps) return;
    const map = mapRef.current;

    markerInstancesRef.current.forEach((m) => m.setMap(null));
    markerInstancesRef.current = [];

    const meetingMarker = new win.google.maps.Marker({
      map,
      position: { lat: centerLat, lng: centerLng },
      title: "Điểm hẹn chung của nhóm",
    });
    markerInstancesRef.current.push(meetingMarker);

    for (const item of markers) {
      const m = new win.google.maps.Marker({
        map,
        position: { lat: item.lat, lng: item.lng },
        title: item.name,
        label: item.id === selectedMarkerId ? "•" : undefined,
      });
      m.addListener("click", () => {
        onSelectMarker(item.id);
      });
      markerInstancesRef.current.push(m);
    }
  }, [mapReady, markers, selectedMarkerId, centerLat, centerLng, onSelectMarker]);

  if (!apiKey || loadFailed) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-subtle)]">
        <LeafletMapCanvas
          centerLat={centerLat}
          centerLng={centerLng}
          zoom={15}
          pinLat={centerLat}
          pinLng={centerLng}
          radiusM={radiusM}
          markers={markers}
          selectedMarkerId={selectedMarkerId}
          interactivePick={pickMeetingPointMode}
          onPickPoint={onPickMeetingPoint}
          onSelectMarker={onSelectMarker}
          onDragEndCenter={(lat, lng) => setDraggedCenter({ lat, lng })}
          ariaLabel="Bản đồ điểm hẹn và quán ăn quanh đây"
          className="h-[360px] w-full lg:h-[540px]"
        />

        {pickMeetingPointMode && (
          <div className="pointer-events-none absolute left-3 right-3 top-3 z-[10] rounded-xl bg-[var(--ink-primary)] px-3.5 py-2 text-center text-xs font-semibold text-white shadow">
            Chạm vào một điểm trên bản đồ để đặt làm điểm hẹn chung
          </div>
        )}

        {draggedCenter && (
          <div className="absolute bottom-4 left-1/2 z-[10] -translate-x-1/2">
            <button
              type="button"
              onClick={() => {
                const target = draggedCenter;
                setDraggedCenter(null);
                onSearchArea(target.lat, target.lng);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[var(--ink-primary)] px-4 text-xs font-semibold text-white shadow-lg hover:opacity-95"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tìm khu vực này</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-subtle)]">
      <div
        ref={containerRef}
        className="h-[360px] w-full lg:h-[540px]"
        aria-label="Bản đồ điểm hẹn và quán ăn quanh đây"
      />

      {pickMeetingPointMode && (
        <div className="absolute left-3 right-3 top-3 rounded-xl bg-[var(--ink-primary)] px-3.5 py-2 text-center text-xs font-semibold text-white shadow">
          Chạm vào một điểm trên bản đồ để đặt làm điểm hẹn chung
        </div>
      )}

      {draggedCenter && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
          <button
            type="button"
            onClick={() => {
              const target = draggedCenter;
              setDraggedCenter(null);
              onSearchArea(target.lat, target.lng);
            }}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[var(--ink-primary)] px-4 text-xs font-semibold text-white shadow-lg hover:opacity-95"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tìm khu vực này</span>
          </button>
        </div>
      )}
    </div>
  );
}

