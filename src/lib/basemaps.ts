// Map styles. Light, Streets and Dark use OpenFreeMap vector tiles (HD, sharp labels).
// Satellite and Terrain use Esri raster tiles with their own attribution.
import type { StyleSpecification } from "maplibre-gl";

export type BasemapId = "light" | "streets" | "dark" | "satellite" | "terrain";

export type Basemap = {
  id: BasemapId;
  label: string;
  style: string | StyleSpecification;
  attribution: string;
  dark: boolean;
};

function rasterStyle(tiles: string[], attribution: string, background = "#0b1220", maxzoom = 19): StyleSpecification {
  return {
    version: 8,
    sources: {
      base: { type: "raster", tiles, tileSize: 256, maxzoom, attribution },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": background } },
      { id: "base-tiles", type: "raster", source: "base" },
    ],
  } as StyleSpecification;
}

const OPENFREEMAP_ATTRIBUTION = "OpenFreeMap © OpenMapTiles Data from OpenStreetMap";

export const BASEMAPS: Basemap[] = [
  {
    id: "light",
    label: "Light",
    dark: false,
    attribution: OPENFREEMAP_ATTRIBUTION,
    style: "https://tiles.openfreemap.org/styles/bright",
  },
  {
    id: "streets",
    label: "Streets",
    dark: false,
    attribution: OPENFREEMAP_ATTRIBUTION,
    style: "https://tiles.openfreemap.org/styles/liberty",
  },
  {
    id: "dark",
    label: "Dark",
    dark: true,
    attribution: OPENFREEMAP_ATTRIBUTION,
    style: "https://tiles.openfreemap.org/styles/dark",
  },
  {
    id: "satellite",
    label: "Satellite",
    dark: true,
    attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    style: rasterStyle(
      ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      "Imagery © Esri, Maxar, Earthstar Geographics",
      "#04060c",
      19,
    ),
  },
  {
    id: "terrain",
    label: "Terrain",
    dark: false,
    attribution: "Tiles © Esri — Esri, HERE, Garmin, USGS",
    style: rasterStyle(
      ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"],
      "Tiles © Esri — Esri, HERE, Garmin, USGS",
      "#dfe7ef",
      19,
    ),
  },
];

export function getBasemap(id: BasemapId | string | null | undefined): Basemap {
  return BASEMAPS.find((b) => b.id === id) || BASEMAPS[0];
}

const STORAGE_KEY = "ts_basemap";

export function loadBasemap(): BasemapId {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value && BASEMAPS.some((b) => b.id === value)) return value as BasemapId;
  } catch {
    // ignore storage errors
  }
  return "light";
}

export function saveBasemap(id: BasemapId) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // ignore storage errors
  }
}
