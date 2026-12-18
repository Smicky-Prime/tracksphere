// Map styles. All are keyless. The preference is saved in localStorage.
import type { StyleSpecification } from "maplibre-gl";

export type BasemapId = "light" | "streets" | "dark" | "satellite" | "terrain";

export type Basemap = { id: BasemapId; label: string; style: StyleSpecification; dark: boolean };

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

const vectorStyle = (url: string): StyleSpecification =>
  ({ version: 8, sources: {}, layers: [], glyphs: "", sprite: "", ...( { url } as any) }) as unknown as StyleSpecification;

export const BASEMAPS: Basemap[] = [
  {
    id: "light",
    label: "Light",
    dark: false,
    style: "https://tiles.openfreemap.org/styles/bright" as unknown as StyleSpecification,
  },
  {
    id: "streets",
    label: "Streets",
    dark: false,
    style: "https://tiles.openfreemap.org/styles/liberty" as unknown as StyleSpecification,
  },
  {
    id: "dark",
    label: "Dark",
    dark: true,
    style: rasterStyle(
      ["https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png"],
      "© OpenStreetMap contributors © CARTO",
      "#0b1220",
      19,
    ),
  },
  {
    id: "satellite",
    label: "Satellite",
    dark: true,
    style: rasterStyle(
      ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics",
      "#04060c",
      19,
    ),
  },
  {
    id: "terrain",
    label: "Terrain",
    dark: false,
    style: rasterStyle(
      ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"],
      "Tiles © Esri — Source: Esri, HERE, Garmin, USGS",
      "#dfe7ef",
      19,
    ),
  },
];

void vectorStyle;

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
