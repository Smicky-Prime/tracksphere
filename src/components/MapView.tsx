// MapLibre map: device pins, accuracy circle, movement trail, live follow, basemap switching,
// place search and custom zoom/compass/follow/fullscreen controls.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LngLatBounds, Map as MlMap, Marker, setWorkerUrl } from "maplibre-gl";
import { Compass, LocateFixed, Maximize2, Minimize2, Minus, Plus, Search } from "lucide-react";
import type { Device } from "../lib/api";
import { BASEMAPS, getBasemap, loadBasemap, saveBasemap, type BasemapId } from "../lib/basemaps";
import { isFresh } from "../lib/util";

export type TrailPoint = { lat: number; lng: number };

type Place = { name: string; detail: string; lat: number; lng: number };

type Props = {
  devices: Device[];
  selectedId?: string | null;
  trail?: TrailPoint[];
  basemap?: BasemapId;
  heightClass?: string;
  onSelect?: (id: string) => void;
  onBasemapChange?: (id: BasemapId) => void;
  showStyleSwitch?: boolean;
  searchable?: boolean;
  follow?: boolean;
  onFollowToggle?: () => void;
  fullscreen?: boolean;
  onFullscreen?: () => void;
  fitKey?: string | number;
  children?: ReactNode;
  className?: string;
  roundedClass?: string;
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

const controlBtn =
  "grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-[#07101d]/90 text-slate-200 shadow-lg backdrop-blur-xl transition hover:bg-white/10 hover:text-white disabled:opacity-50";

export default function MapView({
  devices,
  selectedId = null,
  trail,
  basemap,
  heightClass = "h-[420px]",
  onSelect,
  onBasemapChange,
  showStyleSwitch = false,
  searchable = false,
  follow = false,
  onFollowToggle,
  fullscreen = false,
  onFullscreen,
  fitKey,
  children,
  className = "",
  roundedClass = "rounded-xl border border-white/10",
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markersRef = useRef<Map<string, { marker: Marker; el: HTMLButtonElement }>>(new Map());
  const devicesRef = useRef(devices);
  const trailRef = useRef<TrailPoint[]>(trail || []);
  const selectedRef = useRef<string | null>(selectedId);
  const onSelectRef = useRef(onSelect);
  const initialBasemap = useRef<BasemapId>(basemap || loadBasemap());
  const followKeyRef = useRef("");
  const didFitRef = useRef(false);
  const styleReadyRef = useRef(false);
  const skipQueryRef = useRef("");

  const [internalBasemap, setInternalBasemap] = useState<BasemapId>(() => initialBasemap.current);
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  devicesRef.current = devices;
  trailRef.current = trail || [];
  selectedRef.current = selectedId;
  onSelectRef.current = onSelect;

  const activeBasemap = basemap ?? internalBasemap;
  const activeInfo = getBasemap(activeBasemap);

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
      map.flyTo({ center: coords[0], zoom: 3.2, duration });
    } else {
      const bounds = new LngLatBounds(coords[0], coords[0]);
      for (const c of coords) bounds.extend(c);
      map.fitBounds(bounds, { padding: 64, maxZoom: 12, duration });
    }
    didFitRef.current = true;
  }

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    // MapLibre 6 resolves its worker relative to the bundle; point it at the copied worker file.
    setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.js`);
    const map = new MlMap({
      container: containerRef.current,
      style: getBasemap(initialBasemap.current).style as any,
      center: [0, 20],
      zoom: 1.7,
      attributionControl: false,
    });
    mapRef.current = map;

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

  // Basemap change (skip the first run: the map already started with this style).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!styleReadyRef.current) {
      styleReadyRef.current = true;
      return;
    }
    const apply = () => map.setStyle(getBasemap(activeBasemap).style as any);
    if (!map.isStyleLoaded()) {
      map.once("load", apply);
      return;
    }
    apply();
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
    map.flyTo({ center: [d.lng, d.lat], zoom: Math.max(map.getZoom(), 12), duration: 800, essential: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, selectedId, devices]);

  // Keep the canvas sharp after a size change (fullscreen, layout shift).
  useEffect(() => {
    const id = requestAnimationFrame(() => mapRef.current?.resize());
    return () => cancelAnimationFrame(id);
  }, [heightClass, fullscreen]);

  // Place search with Photon (OpenStreetMap-based geocoder).
  useEffect(() => {
    const q = query.trim();
    if (!searchable || q.length < 2 || q === skipQueryRef.current) {
      setPlaces([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5`);
        const data = await res.json();
        if (cancelled) return;
        const items: Place[] = (data.features || [])
          .map((f: any) => {
            const p = f.properties || {};
            const parts = [p.name, p.city, p.state, p.country].filter(
              (v, i, a) => typeof v === "string" && v && a.indexOf(v) === i,
            );
            return {
              name: p.name || p.city || p.country || "Place",
              detail: parts.slice(1, 3).join(", "),
              lng: f.geometry?.coordinates?.[0],
              lat: f.geometry?.coordinates?.[1],
            };
          })
          .filter((p: Place) => typeof p.lat === "number" && typeof p.lng === "number");
        setPlaces(items);
        setSearchOpen(true);
      } catch {
        if (!cancelled) {
          setPlaces([]);
          setSearchOpen(true);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchable]);

  function pickPlace(place: Place) {
    const map = mapRef.current;
    skipQueryRef.current = place.name;
    setQuery(place.name);
    setSearchOpen(false);
    map?.flyTo({ center: [place.lng, place.lat], zoom: 13, duration: 1200, essential: true });
  }

  function chooseBasemap(id: BasemapId) {
    saveBasemap(id);
    if (basemap === undefined) setInternalBasemap(id);
    onBasemapChange?.(id);
  }

  const attributionLinks =
    activeBasemap === "satellite" ? (
      <>
        Imagery © <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Esri</a>, Maxar, Earthstar Geographics
      </>
    ) : activeBasemap === "terrain" ? (
      <>
        Tiles © <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Esri</a> — Esri, HERE, Garmin, USGS
      </>
    ) : (
      <>
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> ©{" "}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> Data from{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
      </>
    );

  return (
    <div className={`relative ${className}`}>
      <div ref={containerRef} className={`w-full overflow-hidden bg-[#0a1320] ${roundedClass} ${heightClass}`} />

      {/* Basemap switcher */}
      {showStyleSwitch ? (
        <div className="absolute left-3 top-3 z-20 flex max-w-[calc(100%-68px)] gap-0.5 overflow-x-auto rounded-2xl border border-white/10 bg-[#07101d]/90 p-1 shadow-lg backdrop-blur-xl ts-scroll">
          {BASEMAPS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => chooseBasemap(b.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
                activeBasemap === b.id
                  ? "bg-cyan-400/10 text-cyan-200 ring-1 ring-cyan-400/40"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Place search */}
      {searchable ? (
        <div className="absolute left-3 top-[54px] z-30 w-[min(320px,calc(100%-24px))]">
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#07101d]/95 px-3.5 py-2.5 shadow-lg backdrop-blur-xl">
            <Search size={15} className="shrink-0 text-slate-400" />
            <input
              value={query}
              onChange={(e) => {
                if (e.target.value.trim() !== skipQueryRef.current) skipQueryRef.current = "";
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => places.length > 0 && setSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearchOpen(false);
                if (e.key === "Enter" && places[0]) pickPlace(places[0]);
              }}
              placeholder="Search a place..."
              aria-label="Search a place"
              className="w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
            />
            {searching ? (
              <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-cyan-300/70 border-t-transparent" />
            ) : null}
          </div>
          {searchOpen && query.trim().length >= 2 ? (
            <div className="ts-scroll mt-2 max-h-64 overflow-auto rounded-2xl border border-white/10 bg-[#07101d]/95 p-1.5 shadow-2xl backdrop-blur-xl">
              {places.length === 0 ? (
                <p className="px-3 py-2.5 text-xs text-slate-400">{searching ? "Searching…" : "No places found."}</p>
              ) : (
                places.map((p, i) => (
                  <button
                    key={`${p.name}-${i}`}
                    type="button"
                    onClick={() => pickPlace(p)}
                    className="block w-full rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.06]"
                  >
                    <span className="block truncate text-sm font-medium text-slate-100">{p.name}</span>
                    {p.detail ? <span className="block truncate text-[11px] text-slate-400">{p.detail}</span> : null}
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Right map toolbar */}
      <div className="absolute right-3 top-3 z-20 flex flex-col gap-2">
        <button type="button" className={controlBtn} title="Zoom in" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
          <Plus size={17} />
        </button>
        <button type="button" className={controlBtn} title="Zoom out" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
          <Minus size={17} />
        </button>
        <button
          type="button"
          className={controlBtn}
          title="Reset north"
          aria-label="Reset north"
          onClick={() => mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 400 })}
        >
          <Compass size={17} />
        </button>
        {onFollowToggle ? (
          <button
            type="button"
            className={`${controlBtn} ${follow ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-200" : ""}`}
            title={follow ? "Stop following this device" : "Follow this device"}
            aria-label="Follow this device"
            onClick={onFollowToggle}
          >
            <LocateFixed size={17} />
          </button>
        ) : null}
        {onFullscreen ? (
          <button
            type="button"
            className={controlBtn}
            title={fullscreen ? "Exit full screen" : "Full screen"}
            aria-label={fullscreen ? "Exit full screen" : "Full screen"}
            onClick={onFullscreen}
          >
            {fullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        ) : null}
      </div>

      {children}

      {/* Map attribution */}
      <div className="pointer-events-auto absolute bottom-2 right-2 z-10 max-w-[calc(100%-24px)] rounded-lg border border-white/10 bg-[#07101d]/85 px-2.5 py-1 text-right text-[10px] leading-snug text-slate-300 shadow-lg backdrop-blur-xl [&_a]:text-slate-200 [&_a:hover]:underline">
        {attributionLinks}
      </div>

      <span className="sr-only">{activeInfo.label} map style</span>
    </div>
  );
}
