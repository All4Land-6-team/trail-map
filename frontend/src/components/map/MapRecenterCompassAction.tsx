import { useEffect, useState, useSyncExternalStore } from "react";
import type { MapLibreMap } from "maplibre-gl";
import { MapAction } from "./MapAction";
import { compassStore, isRotated, resetNorth } from "./compassStore";

type MapRecenterCompassActionProps = {
  map: MapLibreMap | null;
  onRecenter: () => void | boolean | Promise<void | boolean>;
  recenterLabel?: string;
};

export function MapRecenterCompassAction({ map, onRecenter, recenterLabel = "지도 기준 위치로 돌아가기" }: MapRecenterCompassActionProps) {
  const [actionState, setActionState] = useState<{ map: MapLibreMap | null; next: "recenter" | "compass" }>({ map, next: "recenter" });
  const [pending, setPending] = useState(false);
  const nextAction = actionState.map === map ? actionState.next : "recenter";
  const compass = useSyncExternalStore(compassStore.subscribe, compassStore.get, compassStore.get);
  const willResetNorth = nextAction === "compass" && map !== null && isRotated(compass.map === map ? compass.bearing : map.getBearing());

  // 하단 버튼이 나침반까지 맡으므로 지도 위의 별도 나침반은 숨긴다.
  useEffect(() => compassStore.addSlot(), []);

  return <MapAction
    disabled={!map || pending}
    aria-busy={pending}
    aria-label={pending && recenterLabel === "현재 위치로 이동" ? "현재 위치 확인 중" : willResetNorth ? "지도를 정북 방향으로 맞추기" : recenterLabel}
    onClick={async event => {
      const reset = nextAction === "compass" && map !== null && isRotated(map.getBearing());
      if (reset) {
        resetNorth(map, event.nativeEvent);
        setActionState({ map, next: "recenter" });
        return;
      }
      setPending(true);
      try {
        if (await onRecenter() !== false) setActionState({ map, next: "compass" });
      } finally {
        setPending(false);
      }
    }}
  />;
}
