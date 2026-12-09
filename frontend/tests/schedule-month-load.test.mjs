import { after, test } from "node:test";
import { createServer } from "vite";
import assert from "node:assert/strict";

// 브라우저 localStorage 대신 쓰는 메모리 저장소
const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = { localStorage: globalThis.localStorage, addEventListener: () => {} };

// 로그인 상태 (userId 5)
memory.set("trail-map.auth-session", JSON.stringify({ accessToken: "test", tokenType: "Bearer",
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(), user: { userId: 5, nickname: "등산객", email: "a@example.com" } }));

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const today = new Date();
const todayKey = dateKey(today);
// 처음 불러오는 기간(지난 6개월) 밖에 있는, 등산을 마친 일정
const oldCompleted = { scheduleId: 11, date: "2020-01-11", startTime: "08:00", courseId: 1, courseName: "북한산성코스",
  mountainId: 1, mountainName: "북한산", distanceMeters: 3400, durationSeconds: 7200,
  hikeRecord: { hikeRecordId: 21, status: "COMPLETED", startedAt: "2020-01-11T08:00:00+09:00", endedAt: "2020-01-11T11:00:00+09:00",
    traveledDistanceMeters: 5100, actualDurationSeconds: 10800 } };
const todaySchedule = { ...oldCompleted, scheduleId: 12, date: todayKey, hikeRecord: null };

/** 요청한 기간(from~to)에 들어가는 일정만 돌려주는 가짜 서버. 요청한 기간을 기록한다. */
const requests = [];
let failing = false;
globalThis.fetch = async url => {
  const params = new URL(String(url)).searchParams;
  const from = params.get("from");
  const to = params.get("to");
  requests.push(`${from}~${to}`);
  if (failing) throw new TypeError("Failed to fetch");
  const data = [oldCompleted, todaySchedule].filter(item => item.date >= from && item.date <= to);
  return new Response(JSON.stringify({ success: true, code: "OK", message: "", data }), { status: 200 });
};

const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: "custom", logLevel: "silent" });
after(() => server.close());
const store = await server.ssrLoadModule("/src/store/hikeScheduleStore.ts");

test("처음에는 지난 6개월 ~ 앞으로 6개월 일정만 불러와 더 오래된 완료 일정은 없다", async () => {
  assert.equal(await store.whenScheduleModeReady(), "api");
  assert.equal(requests.length, 1);
  assert.equal(store.findSchedule(todayKey)?.scheduleId, 12);
  assert.equal(store.findSchedule("2020-01-11"), undefined);
});

test("처음 불러온 기간 안의 달은 다시 조회하지 않는다", async () => {
  await store.loadSchedulesForMonth(today);
  assert.equal(requests.length, 1);
});

test("기간 밖의 달을 열면 그 달 일정과 기록 요약을 불러와 합치고, 같은 달은 한 번만 조회한다", async () => {
  await Promise.all([store.loadSchedulesForMonth(new Date(2020, 0, 1)), store.loadSchedulesForMonth("2020-01-11")]);
  assert.deepEqual(requests.slice(1), ["2020-01-01~2020-01-31"]);
  const loaded = store.findSchedule("2020-01-11");
  assert.equal(loaded?.record?.status, "COMPLETED");
  assert.equal(loaded?.record?.traveledKm, 5.1);
  assert.equal(store.findSchedule(todayKey)?.scheduleId, 12, "이미 불러온 일정은 그대로 둔다");

  await store.loadSchedulesForMonth(new Date(2020, 0, 20));
  assert.equal(requests.length, 2);
});

test("윤년 2월은 29일까지 조회하고, 날짜 형식이 아니면 조회하지 않는다", async () => {
  await store.loadSchedulesForMonth("2020-02-15");
  assert.equal(requests.at(-1), "2020-02-01~2020-02-29");
  const count = requests.length;
  await store.loadSchedulesForMonth("");
  assert.equal(requests.length, count);
});

test("조회에 실패한 달은 다음에 다시 조회한다", async () => {
  failing = true;
  await assert.rejects(store.loadSchedulesForMonth("2020-03-01"));
  failing = false;
  const count = requests.length;
  await store.loadSchedulesForMonth("2020-03-01");
  assert.equal(requests.length, count + 1);
});
