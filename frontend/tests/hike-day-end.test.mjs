import test from "node:test";
import assert from "node:assert/strict";
import { finishPastHikeDay, isPastHikeDay } from "../src/store/hikeDayEnd.ts";
import { finishHikeSession, getHikeSession, startHikeSession } from "../src/store/hikeSessionStore.ts";

// 서버 응답을 차례대로 돌려주는 가짜 fetch
let responses = [];
let requests = [];
globalThis.fetch = async (url, init = {}) => {
  requests.push({ url: String(url), method: init.method ?? "GET" });
  const next = responses.shift();
  if (!next) throw new Error("예상하지 못한 요청");
  if (next === "network") throw new TypeError("Failed to fetch");
  return new Response(JSON.stringify({ success: true, code: "SUCCESS_200", message: "", data: next }), { status: 200 });
};
function reset(...next) {
  responses = next;
  requests = [];
}

const storage = new Map();
globalThis.window = {
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  },
};

const schedule = { scheduleId: 6, date: "2026-11-21", startTime: "09:00", courseId: "daenammun",
  serverCourseId: 2, serverMountainId: 1, mountainName: "북한산", courseName: "대남문 코스", distanceKm: 5.6 };
const record = (overrides = {}) => ({
  hikeRecordId: 10, scheduleId: 6, courseId: 2, status: "IN_PROGRESS", startedAt: "2026-11-21T00:05:00Z", endedAt: null,
  traveledDistanceMeters: 1200, actualDurationSeconds: null, traveledPath: [[126.95, 37.63], [126.95, 37.64]],
  courseDistanceMeters: 2_224, coursePath: [[126.95, 37.63], [126.95, 37.65]], ...overrides,
});
const sameDay = new Date(2026, 10, 21, 23, 59);
const nextDay = new Date(2026, 10, 22, 0, 1);

function endCurrentSession() {
  if (getHikeSession() && getHikeSession().phase !== "complete") finishHikeSession();
}

test("일정 날짜가 지난 진행 중 등산만 끝낼 대상이다", () => {
  assert.equal(isPastHikeDay({ phase: "active", schedule }, sameDay), false);
  assert.equal(isPastHikeDay({ phase: "active", schedule }, nextDay), true);
  assert.equal(isPastHikeDay({ phase: "downhill", schedule }, nextDay), true);
  assert.equal(isPastHikeDay({ phase: "complete", schedule }, nextDay), false);
  assert.equal(isPastHikeDay(null, nextDay), false);
});

test("일정 날이 지나면 서버가 종료한 기록으로 완료 상태를 맞춘다", async () => {
  endCurrentSession();
  startHikeSession({ ...schedule }, undefined, false, record());

  reset();
  assert.equal(await finishPastHikeDay(sameDay), false);
  assert.equal(requests.length, 0);
  assert.equal(getHikeSession().phase, "active");

  reset(record({ status: "COMPLETED", endedAt: "2026-11-21T02:05:00Z", actualDurationSeconds: 7_200 }));
  assert.equal(await finishPastHikeDay(nextDay), true);
  assert.match(requests[0].url, /\/api\/v1\/hike-records\/10$/);
  assert.equal(getHikeSession().phase, "complete");
  assert.equal(getHikeSession().finishedAt, "2026-11-21T02:05:00Z");
  assert.equal(getHikeSession().durationSeconds, 7_200);
});

test("서버가 아직 종료하지 않았거나 통신이 끊겼으면 다음 확인 때 다시 본다", async () => {
  endCurrentSession();
  startHikeSession({ ...schedule }, undefined, false, record({ hikeRecordId: 11 }));

  reset(record({ hikeRecordId: 11 }));
  assert.equal(await finishPastHikeDay(nextDay), false);
  reset("network");
  assert.equal(await finishPastHikeDay(nextDay), false);
  assert.equal(getHikeSession().phase, "active");
});

test("예시 데이터 모드 등산은 서버 확인 없이 바로 끝낸다", async () => {
  endCurrentSession();
  startHikeSession({ ...schedule, scheduleId: undefined }, "bukhansan", false);

  reset();
  assert.equal(await finishPastHikeDay(nextDay), true);
  assert.equal(requests.length, 0);
  assert.equal(getHikeSession().phase, "complete");
});
