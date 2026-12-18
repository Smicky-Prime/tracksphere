// MapLibre map: device pins, accuracy circle, movement trail, live follow and basemap switching.
import { useEffect, useRef, type ReactNode } from "react";
import { LngLatBounds, Map as MlMap, Marker, NavigationControl, ScaleControl } from "maplibre-gl";
import type { Device } from "../lib/api";
import { getBasemap, loadBasemap, type BasemapId } from "../lib/basemaps";
import { isFresh } from "../lib/util";

export type TrailPoint = { lat: number; lng: number };

type Props = {
  devices: Device[];
  selectedId?: string | null;
  trail?: TrailPoint[];
  basemap?: BasemapId;
  heightClass?: string;
  onSelect?: (id: string) => void;
  follow?: boolean;
  fitKey?: string | number;
  children?: ReactNode;
  className?: string;
};

const EMPTY_COLLECTION = { type: "FeatureCollection", features: [] };

function accuracyFeature(lat: number, lng: number, radiusMeters: number) {
  const m = Math.max(5, Math.min(5000, radiusMeters || 20));
  const dLat = m / 111_320;
  const dLng = m / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: number[][] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ring.push([lng + Math.cos(a) * dLng, lat + Math.sin(a) * dLat]);
  }
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } };
}

export default function MapView({
  devices,
  selectedId = null,
  trail,
  basemap,
  heightClass = "h-[420px]",
  onSelect,
  follow = false,
  fitKey,
  children,
  className = "",
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markersRef = useRef<Map<string, { marker: Marker; el: HTMLButtonElement }>>(new Map());
  const devicesRef = useRef(devices);
  const trailRef = useRef<TrailPoint[]>(trail || []);
  const selectedRef = useRef<string | null>(selectedId);
  const followRef = useRef(follow);
  const onSelectRef = useRef(onSelect);
  const initialBasemap = useRef<BasemapId>(basemap || loadBasemap());
  const followKeyRef = useRef("");
  const didFitRef = useRef(false);

  devicesRef.current = devices;
  trailRef.current = trail || [];
  selectedRef.current = selectedId;
  followRef.current = follow;
  onSelectRef.current = onSelect;

  const activeBasemap = basemap || initialBasemap.current;

  function ensureOverlays() {
    const map = mapRef.current;
    if (!map) return;
    try {
      if (!map.getSource("trail")) {
        map.addSource("trail", { type: "geojson", data: EMPTY_COLLECTION } as any);
        map.addLayer({
          id: "trail-glow",
          type: "line",
          source: "trail",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#22d3ee", "line-width": 9, "line-opacity": 0.22 },
        } as any);
        map.addLayer({
          id: "trail-line",
          type: "line",
          source: "trail",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#22d3ee", "line-width": 3 },
        } as any);
      }
      if (!map.getSource("accuracy")) {
        map.addSource("accuracy", { type: "geojson", data: EMPTY_COLLECTION } as any);
        map.addLayer({
          id: "accuracy-fill",
          type: "fill",
          source: "accuracy",
          paint: { "fill-color": "#22d3ee", "fill-opacity": 0.14 },
        } as any);
        map.addLayer({
          id: "accuracy-line",
          type: "line",
          source: "accuracy",
          paint: { "line-color": "#22d3ee", "line-width": 1.2, "line-opacity": 0.65 },
        } as any);
      }
    } catch {
      // The style may still be loading.
    }
  }

  function updateTrail() {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("trail") as any;
    if (!source) return;
    const pts = trailRef.current || [];
    if (pts.length < 2) {
      source.setData(EMPTY_COLLECTION);
      return;
    }
    source.setData({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: pts.map((p) => [p.lng, p.lat]) },
    });
  }

  function updateAccuracy() {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource("accuracy") as any;
    if (!source) return;
    const selected = devicesRef.current.find((d) => d.id === selectedRef.current);
    if (selected && typeof selected.lat === "number" && typeof selected.lng === "number" && selected.accuracy) {
      source.setData(accuracyFeature(selected.lat, selected.lng, selected.accuracy));
    } else {
      source.setData(EMPTY_COLLECTION);
    }
  }

  function updateMarkers() {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Set<string>();
    for (const d of devicesRef.current) {
      if (typeof d.lat !== "number" || typeof d.lng !== "number") continue;
      seen.add(d.id);
      let entry = markersRef.current.get(d.id);
      if (!entry) {
        const el = document.createElement("button");
        el.type = "button";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onSelectRef.current?.(d.id);
        });
        const marker = new Marker({ element: el, anchor: "bottom" }).setLngLat([d.lng, d.lat]).addTo(map);
        entry = { marker, el };
        markersRef.current.set(d.id, entry);
      }
      entry.marker.setLngLat([d.lng, d.lat]);
      entry.el.title = `${d.name} (${d.publicId})`;
      entry.el.setAttribute("aria-label", d.name);
      entry.el.className = [
        "ts-marker",
        d.status,
        selectedRef.current === d.id ? "selected" : "",
        isFresh(d) ? "" : "stale",
      ]
        .filter(Boolean)
        .join(" ");
    }
    for (const [id, entry] of markersRef.current) {
      if (!seen.has(id)) {
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }
    updateAccuracy();
  }

  function fitAll(duration = 650) {
    const map = mapRef.current;
    if (!map) return;
    const coords = devicesRef.current
      .filter((d) => typeof d.lat === "number" && typeof d.lng === "number")
      .map((d) => [d.lng as number, d.lat as number] as [number, number]);
    if (!coords.length) return;
    if (coords.length === 1) {
      map.flyTo({ center: coords[0], zoom: 14, duration });
    } else {
      const bounds = new LngLatBounds(coords[0], coords[0]);
      for (const c of coords) bounds.extend(c);
      map.fitBounds(bounds, { padding: 64, maxZoom: 15, duration });
    }
    didFitRef.current = true;
  }

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MlMap({
      container: containerRef.current,
      style: getBasemap(initialBasemap.current).style as any,
      center: [0, 20],
      zoom: 1.7,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: true }), "top-right");
    map.addControl(new ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-left");

    const onStyleLoad = () => {
      ensureOverlays();
      updateTrail();
      updateAccuracy();
    };
    map.on("load", () => {
      onStyleLoad();
      updateMarkers();
      if (!didFitRef.current) fitAll(400);
    });
    map.on("style.load", onStyleLoad);

    return () => {
      for (const entry of markersRef.current.values()) entry.marker.remove();
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!map.isStyleLoaded()) {
      map.once("load", () => map.setStyle(getBasemap(activeBasemap).style as any));
      return;
    }
    map.setStyle(getBasemap(activeBasemap).style as any);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBasemap]);

  // Device pins and accuracy circle.
  useEffect(() => {
    updateMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices, selectedId]);

  // Trail line.
  useEffect(() => {
    updateTrail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trail]);

  // Fit all when the parent changes fitKey.
  useEffect(() => {
    if (fitKey === undefined) return;
    const map = mapRef.current;
    if (!map) return;
    const run = () => fitAll();
    if (map.loaded()) run();
    else map.once("load", run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Follow the selected device.
  useEffect(() => {
    if (!follow) return;
    const map = mapRef.current;
    if (!map) return;
    const d = devices.find((x) => x.id === selectedId);
    if (!d || typeof d.lat !== "number" || typeof d.lng !== "number") return;
    const key = `${d.id}:${d.lat.toFixed(5)}:${d.lng.toFixed(5)}`;
    if (followKeyRef.current === key) return;
    followKeyRef.current = key;
    map.flyTo({ center: [d.lng, d.lat], zoom: Math.max(map.getZoom(), 14), duration: 800, essential: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, selectedId, devices]);

  void followRef;

  return (
    <div className={`relative ${className}`}>
      <div ref={containerRef} className={`w-full overflow-hidden rounded-2xl border border-white/10 ${heightClass}`} />
      {children}
    </div>
  );
}
