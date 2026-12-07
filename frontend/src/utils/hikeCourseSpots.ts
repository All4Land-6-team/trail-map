import type { HikeSpot } from "../types/hike";

/** `/courses/{코스}/spots/map` 응답 한 건 (코스에 연결된 공식 시설과 사용자 스팟) */
export type HikeCourseSpotMarker = {
  targetType: "FACILITY" | "USER_SPOT";
  targetId: number;
  name: string;
  type: "REST_AREA" | "DRINKING_FOUNTAIN" | "RESTROOM" | "PHOTO_SPOT" | "OTHER";
  longitude: number;
  latitude: number;
};

const KINDS: Partial<Record<HikeCourseSpotMarker["type"], HikeSpot["kind"]>> = {
  REST_AREA: "shelter", DRINKING_FOUNTAIN: "water", RESTROOM: "restroom", PHOTO_SPOT: "photo",
};

/**
 * 코스 탐색 지도와 같은 코스 스팟 API 응답을 등산 지도 스팟으로 바꾼다.
 * 종류를 알 수 없는 스팟(기타)과 좌표가 잘못된 스팟은 뺀다. ID는 코스 탐색 화면과 같은 형식이다.
 */
export function toHikeCourseSpots(markers: readonly HikeCourseSpotMarker[]): HikeSpot[] {
  return markers.flatMap(marker => {
    const kind = KINDS[marker.type];
    if (!kind || !Number.isFinite(marker.longitude) || !Number.isFinite(marker.latitude)) return [];
    const user = marker.targetType === "USER_SPOT";
    return [{
      id: user ? `USER_SPOT:${marker.targetId}` : `facility-${marker.targetId}`,
      kind, name: marker.name, position: [marker.longitude, marker.latitude], source: user ? "user" : "official",
    }];
  });
}

/** 근처 시설 알림은 공식 시설에만 띄운다. 사용자 등록 스팟은 지도에만 보인다. */
export function isNearbyAlertSpot(spot: HikeSpot) {
  return spot.source !== "user";
}
