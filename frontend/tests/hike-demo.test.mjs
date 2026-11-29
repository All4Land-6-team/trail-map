import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_STEP_METERS, nextDemoPosition } from "../src/hooks/useHikeTracking.ts";
import { distanceMeters, pathLengthMeters } from "../src/utils/hikeTracking.ts";

globalThis.window = { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };

// 북쪽으로 약 222m 올라가는 코스 (시작점 → 정상)
const route = [[126.95, 37.63], [126.95, 37.631], [126.95, 37.632]];
const total = pathLengthMeters(route);

test("시연 모드는 지금 진행 거리에서 한 걸음만큼 코스를 따라 전진한다", () => {
  const first = nextDemoPosition(route, 0);
  assert.ok(Math.abs(distanceMeters(route[0], first) - DEMO_STEP_METERS) < 0.5);
  const later = nextDemoPosition(route, 100);
  assert.ok(Math.abs(distanceMeters(route[0], later) - (100 + DEMO_STEP_METERS)) < 0.5);
});

test("코스 끝 직전에는 끝점에서 멈추고, 끝이면 더 움직이지 않는다", () => {
  assert.deepEqual(nextDemoPosition(route, total - 5), route.at(-1));
  assert.equal(nextDemoPosition(route, total), undefined);
  assert.equal(nextDemoPosition([route[0]], 0), undefined);
});

test("하산 중에는 뒤집은 코스를 따라 정상에서 출발점 쪽으로 내려간다", () => {
  const downhill = [...route].reverse();
  const point = nextDemoPosition(downhill, 0);
  assert.ok(point[1] < route.at(-1)[1]);
  assert.ok(Math.abs(distanceMeters(route.at(-1), point) - DEMO_STEP_METERS) < 0.5);
});
