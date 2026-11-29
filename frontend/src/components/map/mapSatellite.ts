import type { MapLibreMap } from "maplibre-gl";

export const SATELLITE_SOURCE = "trail-map-satellite";
export const SATELLITE_LAYER = "trail-map-satellite-layer";

export function mapTilerSatelliteTileUrl(key: string) {
  return `https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${encodeURIComponent(key)}`;
}

type SatelliteMap = Pick<MapLibreMap, "addLayer" | "addSource" | "getLayer" | "getSource" | "getStyle" | "isStyleLoaded" | "removeLayer" | "removeSource">;

export function installSatelliteLayer(map: SatelliteMap, tiles: string, attribution: string, tileSize = 256) {
  if (!map.isStyleLoaded()) return;
  if (!map.getSource(SATELLITE_SOURCE)) map.addSource(SATELLITE_SOURCE, {
    type: "raster", tiles: [tiles], tileSize, attribution,
  });
  if (!map.getLayer(SATELLITE_LAYER)) {
    const firstOverlay = map.getStyle().layers.find(layer =>
      layer.id.startsWith("enhanced-route-") || layer.id.startsWith("course-route-")
      || layer.id.startsWith("discovery-") || layer.id.startsWith("base-map-route-"));
    map.addLayer({ id: SATELLITE_LAYER, type: "raster", source: SATELLITE_SOURCE }, firstOverlay?.id);
  }
}

export function removeSatelliteLayer(map: SatelliteMap) {
  if (map.getLayer(SATELLITE_LAYER)) map.removeLayer(SATELLITE_LAYER);
  if (map.getSource(SATELLITE_SOURCE)) map.removeSource(SATELLITE_SOURCE);
}
