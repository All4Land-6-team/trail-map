import assert from "node:assert/strict";
import test from "node:test";

const { toHikeCourseSpots, isNearbyAlertSpot } = await import("../src/utils/hikeCourseSpots.ts");

const marker = (targetType, targetId, type, name = "스팟") => ({ targetType, targetId, mountainId: 1, name, type, longitude: 126.95, latitude: 37.65 });

test("코스 스팟 API 응답을 공식 시설과 사용자 스팟이 섞인 등산 지도 스팟으로 바꾼다", () => {
  const spots = toHikeCourseSpots([
    marker("FACILITY", 3, "RESTROOM", "산성입구화장실"),
    marker("FACILITY", 4, "REST_AREA"),
    marker("USER_SPOT", 1, "PHOTO_SPOT", "사진스팟"),
    marker("USER_SPOT", 2, "DRINKING_FOUNTAIN"),
  ]);
  assert.deepEqual(spots.map(spot => [spot.id, spot.kind, spot.source]), [
    ["facility-3", "restroom", "official"],
    ["facility-4", "shelter", "official"],
    ["USER_SPOT:1", "photo", "user"],
    ["USER_SPOT:2", "water", "user"],
  ]);
  assert.deepEqual(spots[2].position, [126.95, 37.65]);
});

test("종류를 알 수 없거나 좌표가 잘못된 스팟은 뺀다", () => {
  assert.deepEqual(toHikeCourseSpots([
    marker("FACILITY", 5, "OTHER"),
    { ...marker("USER_SPOT", 6, "RESTROOM"), longitude: Number.NaN },
  ]), []);
});

test("근처 시설 알림은 공식 시설에만 띄운다", () => {
  const [official, user] = toHikeCourseSpots([marker("FACILITY", 3, "RESTROOM"), marker("USER_SPOT", 2, "RESTROOM")]);
  assert.equal(isNearbyAlertSpot(official), true);
  assert.equal(isNearbyAlertSpot(user), false);
  // 예시 코스 스팟(출처 없음)은 지금처럼 알린다.
  assert.equal(isNearbyAlertSpot({ id: "water-1", kind: "water", name: "음수대", position: [0, 0] }), true);
});
