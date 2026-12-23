"use client";

import "leaflet/dist/leaflet.css";
import type LType from "leaflet";
import { useEffect, useRef, useState } from "react";

export interface LeafletMarkerItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface LeafletMapCanvasProps {
  centerLat: number;
  centerLng: number;
  zoom?: number;
  pinLat?: number | null;
  pinLng?: number | null;
  draggablePin?: boolean;
  radiusM?: number | null;
  markers?: LeafletMarkerItem[];
  selectedMarkerId?: string | null;
  interactivePick?: boolean;
  onPickPoint?: (lat: number, lng: number) => void;
  onSelectMarker?: (id: string) => void;
  onDragEndCenter?: (lat: number, lng: number) => void;
  ariaLabel?: string;
  className?: string;
}

function createPrimaryPinIcon(L: typeof LType) {
  return L.divIcon({
    className: "tdd-map-pin",
    html: `<svg width="32" height="40" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 3px 6px rgba(0,0,0,0.35));"><path d="M16 1C8.268 1 2 7.268 2 15C2 24.75 16 39 16 39C16 39 30 24.75 30 15C30 7.268 23.732 1 16 1Z" fill="#C4492D" stroke="#FFFFFF" stroke-width="2.5"/><circle cx="16" cy="15" r="5" fill="#FFFFFF"/></svg>`,
    iconSize: [32, 40],
    iconAnchor: [16, 39],
  });
}

function createPlaceMarkerIcon(L: typeof LType, selected: boolean) {
  const fill = selected ? "#C4492D" : "#2B211A";
  const size = selected ? 20 : 14;
  return L.divIcon({
    className: "tdd-map-pin",
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${fill};border:2.5px solid #FFFFFF;box-shadow:0 2px 5px rgba(0,0,0,0.35);"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export function LeafletMapCanvas({
  centerLat,
  centerLng,
  zoom = 16,
  pinLat = null,
  pinLng = null,
  draggablePin = false,
  radiusM = null,
  markers = [],
  selectedMarkerId = null,
  interactivePick = false,
  onPickPoint,
  onSelectMarker,
  onDragEndCenter,
  ariaLabel = "Bản đồ OpenStreetMap",
  className = "h-[320px] w-full",
}: LeafletMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const primaryPinRef = useRef<LType.Marker | null>(null);
  const circleRef = useRef<LType.Circle | null>(null);
  const markersLayerRef = useRef<LType.LayerGroup | null>(null);

  const [mapReady, setMapReady] = useState(false);

  const interactivePickRef = useRef(interactivePick);
  const draggablePinRef = useRef(draggablePin);
  const onPickPointRef = useRef(onPickPoint);
  const onSelectMarkerRef = useRef(onSelectMarker);
  const onDragEndCenterRef = useRef(onDragEndCenter);

  useEffect(() => {
    interactivePickRef.current = interactivePick;
  }, [interactivePick]);

  useEffect(() => {
    draggablePinRef.current = draggablePin;
  }, [draggablePin]);

  useEffect(() => {
    onPickPointRef.current = onPickPoint;
  }, [onPickPoint]);

  useEffect(() => {
    onSelectMarkerRef.current = onSelectMarker;
  }, [onSelectMarker]);

  useEffect(() => {
    onDragEndCenterRef.current = onDragEndCenter;
  }, [onDragEndCenter]);

  useEffect(() => {
    let active = true;
    let resizeObserver: ResizeObserver | null = null;
    const container = containerRef.current;
    if (!container) return;

    void (async () => {
      const mod = await import("leaflet");
      if (!active || !containerRef.current) return;
      const L = (mod.default ?? mod) as typeof LType;
      leafletRef.current = L;

      const map = L.map(containerRef.current, {
        center: [centerLat, centerLng],
        zoom,
        zoomControl: true,
        attributionControl: false,
      });

      L.control.attribution({ prefix: false, position: "bottomright" }).addTo(map);

      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap",
      }).addTo(map);

      const layerGroup = L.layerGroup().addTo(map);
      markersLayerRef.current = layerGroup;

      map.on("click", (evt: LType.LeafletMouseEvent) => {
        if (interactivePickRef.current) {
          onPickPointRef.current?.(evt.latlng.lat, evt.latlng.lng);
        }
      });

      map.on("dragend", () => {
        const c = map.getCenter();
        onDragEndCenterRef.current?.(c.lat, c.lng);
      });

      mapRef.current = map;
      setMapReady(true);

      requestAnimationFrame(() => {
        map.invalidateSize();
      });

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          map.invalidateSize();
        });
        resizeObserver.observe(containerRef.current);
      }
    })();

    return () => {
      active = false;
      resizeObserver?.disconnect();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      primaryPinRef.current = null;
      circleRef.current = null;
      markersLayerRef.current = null;
      leafletRef.current = null;
      setMapReady(false);
    };
    // Initialize map once on mount; prop updates pan/sync layers without recreating the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const map = mapRef.current;
    const current = map.getCenter();
    const moved =
      Math.abs(current.lat - centerLat) > 0.00005 ||
      Math.abs(current.lng - centerLng) > 0.00005;
    if (moved) {
      map.panTo([centerLat, centerLng]);
    }
  }, [mapReady, centerLat, centerLng]);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !leafletRef.current) return;
    const L = leafletRef.current;
    const map = mapRef.current;

    if (pinLat != null && pinLng != null) {
      if (!primaryPinRef.current) {
        const marker = L.marker([pinLat, pinLng], {
          icon: createPrimaryPinIcon(L),
          draggable: draggablePinRef.current,
          title: "Vị trí đã chọn",
        }).addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          onPickPointRef.current?.(pos.lat, pos.lng);
        });
        primaryPinRef.current = marker;
      } else {
        primaryPinRef.current.setLatLng([pinLat, pinLng]);
        if (primaryPinRef.current.dragging) {
          if (draggablePin) {
            primaryPinRef.current.dragging.enable();
          } else {
            primaryPinRef.current.dragging.disable();
          }
        }
      }
    } else if (primaryPinRef.current) {
      primaryPinRef.current.remove();
      primaryPinRef.current = null;
    }
  }, [mapReady, pinLat, pinLng, draggablePin]);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !leafletRef.current) return;
    const L = leafletRef.current;
    const map = mapRef.current;

    if (circleRef.current) {
      circleRef.current.remove();
      circleRef.current = null;
    }

    if (radiusM && radiusM > 0) {
      circleRef.current = L.circle([centerLat, centerLng], {
        radius: radiusM,
        color: "#C4492D",
        opacity: 0.45,
        weight: 1.5,
        fillColor: "#C4492D",
        fillOpacity: 0.08,
      }).addTo(map);
    }
  }, [mapReady, centerLat, centerLng, radiusM]);

  useEffect(() => {
    if (!mapReady || !markersLayerRef.current || !leafletRef.current) return;
    const L = leafletRef.current;
    const layer = markersLayerRef.current;
    layer.clearLayers();

    for (const item of markers) {
      const m = L.marker([item.lat, item.lng], {
        icon: createPlaceMarkerIcon(L, item.id === selectedMarkerId),
        title: item.name,
      });
      m.bindTooltip(item.name, { direction: "top" });
      m.on("click", () => {
        onSelectMarkerRef.current?.(item.id);
      });
      m.addTo(layer);
    }
  }, [mapReady, markers, selectedMarkerId]);

  return (
    <div
      className={`tdd-leaflet-map isolate relative overflow-hidden bg-[var(--bg-subtle)] ${interactivePick ? "cursor-crosshair" : ""} ${className}`}
    >
      {!mapReady && (
        <div
          role="status"
          aria-label="Đang tải bản đồ"
          className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--bg-subtle)] text-xs font-medium text-[var(--ink-muted)]"
        >
          Đang tải bản đồ…
        </div>
      )}
      <div ref={containerRef} role="region" aria-label={ariaLabel} className="h-full w-full" />
    </div>
  );
}

