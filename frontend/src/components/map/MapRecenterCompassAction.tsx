import { useEffect, useState, useSyncExternalStore } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { MapAction } from "./MapAction";
import { CompassNeedle } from "./MapCompassAction";
import { compassStore, isRotated, resetNorth } from "./compassStore";

type MapRecenterCompassActionProps = {
  /** 없으면 화면에서 가장 최근에 만든 지도(compassStore)를 쓴다. */
  map?: MapLibreMap | null;
  /** 기준 위치(현재 위치·코스 전체 등)로 옮긴다. false를 돌려주면 옮기지 못한 것으로 본다. */
  onRecenter: () => void | boolean | Promise<void | boolean>;
  recenterLabel?: string;
};

/** 손가락(마우스) 무게중심이 이만큼 움직이면 지도를 끌어 기준 위치를 벗어난 것으로 본다. 두 손가락 회전·확대는 무게중심이 거의 그대로다. */
const PAN_TOLERANCE_PX = 40;

type Mode = "away" | "here" | "rotated";

/**
 * 기준 위치 · 정북 맞춤을 하나로 합친 지도 버튼 (카카오맵 내 위치 버튼처럼).
 *
 * ① 기준 위치를 벗어남 → 위치 아이콘. 누르면 정북으로 맞추고 기준 위치로 옮긴다 → ②
 * ② 기준 위치, 북쪽이 위 → 채운(초록) 위치 아이콘. 누르면 다시 기준 위치로 맞춘다.
 * ③ 손으로 지도를 돌림(기준 위치든 아니든) → N 바늘(돌린 각도 반영). 누르면 정북으로 맞춘다 → ②(기준 위치였으면) 또는 ①
 * ②·③에서 손으로 지도를 끌면 ①로 돌아간다. 코드로 옮기거나 돌리는 것(등산 내비가 진행 방향으로 돌리기 등)은
 * 벗어나거나 돌린 것으로 보지 않는다.
 */
export function MapRecenterCompassAction({ map: mapProp, onRecenter, recenterLabel = "지도 기준 위치로 돌아가기" }: MapRecenterCompassActionProps) {
  const compass = useSyncExternalStore(compassStore.subscribe, compassStore.get, compassStore.get);
  const map = mapProp === undefined ? compass.map : mapProp;
  const [here, setHere] = useState<{ map: MapLibreMap | null; value: boolean }>({ map, value: false });
  // 손으로 돌렸는지. 등산 내비처럼 코드가 돌린 지도는 ②(초록)로 둔다.
  const [handRotated, setHandRotated] = useState<{ map: MapLibreMap | null; value: boolean }>({ map, value: false });
  const [pending, setPending] = useState(false);
  const atBase = here.map === map && here.value;
  const bearing = map ? (compass.map === map ? compass.bearing : map.getBearing()) : 0;
  const rotatedByHand = handRotated.map === map && handRotated.value && isRotated(bearing);
  // 손으로 돌렸으면 기준 위치를 벗어났어도 N 바늘을 먼저 보여 준다.
  const mode: Mode = rotatedByHand ? "rotated" : atBase ? "here" : "away";

  // 이 버튼이 정북 맞춤까지 맡으므로 지도 위 나침반은 숨긴다.
  useEffect(() => compassStore.addSlot(), []);

  // 손으로 돌리면(originalEvent가 있는 회전) 표시해 둔다.
  useEffect(() => {
    if (!map) return;
    const rotate = (event: { originalEvent?: unknown }) => { if (event.originalEvent) setHandRotated({ map, value: true }); };
    map.on("rotate", rotate);
    return () => { map.off("rotate", rotate); };
  }, [map]);

  // 손으로 지도를 끌면 ①로. 마우스 오른쪽·Ctrl 끌기(회전)와 두 손가락 회전·확대는 무게중심이 거의 안 움직여 제외된다.
  useEffect(() => {
    if (!map || !atBase) return;
    const container = map.getCanvasContainer();
    const pointers = new Map<number, { x: number; y: number }>();
    let origin: { x: number; y: number } | null = null;
    let rotating = false;
    const centroid = () => {
      let x = 0, y = 0;
      pointers.forEach(point => { x += point.x; y += point.y; });
      return { x: x / pointers.size, y: y / pointers.size };
    };
    const down = (event: PointerEvent) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      rotating = event.pointerType === "mouse" && (event.button === 2 || event.ctrlKey);
      origin = centroid();
    };
    const move = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (rotating || !origin) return;
      const now = centroid();
      if (Math.hypot(now.x - origin.x, now.y - origin.y) > PAN_TOLERANCE_PX) setHere({ map, value: false });
    };
    const up = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      // 손가락 하나를 떼면 무게중심이 튀므로 남은 손가락 기준으로 다시 잰다.
      origin = pointers.size ? centroid() : null;
    };
    container.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      container.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [map, atBase]);

  const label = pending && recenterLabel === "현재 위치로 이동" ? "현재 위치 확인 중"
    : mode === "rotated" ? "지도를 정북 방향으로 맞추기" : recenterLabel;

  return <MapAction
    variant={mode === "here" ? "brand" : "neutral"}
    iconName="Locate"
    icon={mode === "rotated" ? <CompassNeedle bearing={bearing} /> : undefined}
    className={["af-map-recenter", mode === "rotated" && "af-map-compass"].filter(Boolean).join(" ")}
    data-mode={mode}
    disabled={!map || pending}
    aria-busy={pending}
    aria-label={label}
    title={label}
    onClick={async event => {
      if (!map) return;
      setHandRotated({ map, value: false });
      if (mode === "rotated") {
        resetNorth(map, event.nativeEvent);
        return;
      }
      // ①에서 누르면 정북으로 먼저 맞춘 뒤 옮긴다. (옮기는 애니메이션이 방위를 그대로 두는 경우가 있어 바로 맞춘다.)
      if (mode === "away" && isRotated(map.getBearing())) map.setBearing(0);
      setPending(true);
      try {
        if (await onRecenter() !== false) setHere({ map, value: true });
      } finally {
        setPending(false);
      }
    }}
  />;
}
