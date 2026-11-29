import { useEffect, useId, useRef, useState } from "react";
import type { MapLibreMap } from "maplibre-gl";
import { MapAction } from "./MapAction";
import { installSatelliteLayer, mapTilerSatelliteTileUrl, removeSatelliteLayer } from "./mapSatellite";
import "./map-layer-action.css";

const mapTilerKey = import.meta.env.VITE_MAPTILER_KEY;
const satelliteTiles = mapTilerKey
  ? mapTilerSatelliteTileUrl(mapTilerKey) : "";
const satelliteAttribution = '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener noreferrer">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';

type MapLayerActionProps = { map: MapLibreMap | null; className?: string };

export function MapLayerAction({ map, className }: MapLayerActionProps) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [satellite, setSatellite] = useState(false);
  const [error, setError] = useState(false);
  const controlRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!controlRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  useEffect(() => {
    if (!map || !satellite || !satelliteTiles) return;
    const showSatellite = () => installSatelliteLayer(map, satelliteTiles, satelliteAttribution, 512);
    const onError = (event: unknown) => {
      if (typeof event !== "object" || event === null || !("sourceId" in event) || event.sourceId !== "trail-map-satellite") return;
      setSatellite(false);
      setError(true);
    };
    map.on("style.load", showSatellite);
    map.on("error", onError);
    showSatellite();
    return () => {
      map.off("style.load", showSatellite);
      map.off("error", onError);
      removeSatelliteLayer(map);
    };
  }, [map, satellite]);

  return <div ref={controlRef} className={["af-map-layer-control", className].filter(Boolean).join(" ")}>
    <MapAction aria-label="지도 레이어 선택" aria-expanded={open} aria-controls={menuId} aria-pressed={satellite} disabled={!map}
      onClick={() => setOpen(value => !value)} icon={<svg className="af-map-layer-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M11.45 3.9Q12 3.6 12.55 3.9l7.2 4q.55.3 0 .6l-7.2 4q-.55.3-1.1 0l-7.2-4q-.55-.3 0-.6l7.2-4Z" />
        <path d="m4 11.9 7.45 4.1q.55.3 1.1 0L20 11.9M4 15.7l7.45 4.1q.55.3 1.1 0L20 15.7" />
      </svg>} />
    <div id={menuId} className="af-map-layer-menu" data-open={open} role="group" aria-label="지도 스타일" aria-hidden={!open} inert={!open}
      onKeyDown={event => { if (event.key === "Escape") { setOpen(false); controlRef.current?.querySelector("button")?.focus(); } }}>
      <button type="button" aria-pressed={!satellite} onClick={() => { setSatellite(false); setError(false); setOpen(false); }}>
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m2.5 5 5-2 5 2 5-2v12l-5 2-5-2-5 2V5ZM7.5 3v12m5-10v12" /></svg>
        기본
      </button>
      <button type="button" aria-pressed={satellite} disabled={!satelliteTiles}
        title={!satelliteTiles ? "MapTiler 키 설정이 필요해요" : undefined}
        onClick={() => { setSatellite(true); setError(false); setOpen(false); }}>
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="14.5" cy="5.5" r="2" /><path d="m2.5 15 4.5-5 3 3 2.5-2.5 5 4.5v2h-15v-2Z" /></svg>
        위성
      </button>
    </div>
    {error && <span className="af-map-layer-error" role="alert">위성 지도를 불러오지 못했어요.</span>}
  </div>;
}
