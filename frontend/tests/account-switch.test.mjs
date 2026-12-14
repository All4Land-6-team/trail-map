import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import assert from "node:assert/strict";

// 같은 기기에서 로그아웃 후 다른 계정으로 로그인하면 이전 계정의 일정·기록·진행 중 등산이 남지 않아야 한다.
// 페이지를 새로 불러오지 않고 계정이 바뀌므로 메모리 저장소도 비워야 한다.

const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
  get length() { return memory.size; },
  key: index => [...memory.keys()][index] ?? null,
};
globalThis.window = { localStorage: globalThis.localStorage, addEventListener: () => {} };

const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
const sessionFor = userId => ({ accessToken: `token-${userId}`, tokenType: "Bearer", expiresAt,
  user: { userId, nickname: `사용자${userId}`, email: `u${userId}@example.com` } });
memory.set("trail-map.auth-session", JSON.stringify(sessionFor(5)));

const scheduleFor = userId => ({ scheduleId: userId * 100, date: "2026-12-14", startTime: "08:00",
  courseId: "db-1", serverCourseId: 1, serverMountainId: 1, mountainName: "북한산", courseName: `코스${userId}`, distanceKm: 3.4 });

const requests = [];
let withdrawFails = false;

// 서버는 요청한 토큰의 계정 일정만 돌려준다.
globalThis.fetch = async (url, init = {}) => {
  const token = new Headers(init.headers).get("Authorization")?.replace("Bearer token-", "");
  const ok = data => new Response(JSON.stringify({ success: true, code: "OK", message: "", data }), { status: 200 });
  if (String(url).includes("/logout")) return ok(null);
  if (String(url).includes("/users/me") && init.method === "DELETE") {
    requests.push({ url: String(url), method: init.method, token });
    return withdrawFails ? new Response(JSON.stringify({ message: "탈퇴 실패" }), { status: 500 }) : ok(null);
  }
  if (String(url).includes("/hike-schedules")) return ok(token ? [scheduleFor(Number(token))] : []);
  return ok(null);
};

const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: "custom", logLevel: "silent" });
after(() => server.close());
const auth = await server.ssrLoadModule("/src/store/authStore.ts");
const authApi = await server.ssrLoadModule("/src/api/auth.ts");
const schedules = await server.ssrLoadModule("/src/store/hikeScheduleStore.ts");
const sessions = await server.ssrLoadModule("/src/store/hikeSessionStore.ts");
const snapshot = await server.ssrLoadModule("/src/store/hikeSessionSnapshot.ts");

test("다른 계정으로 로그인하면 일정·기록 목록을 새 계정으로 다시 불러온다", async () => {
  assert.equal(await schedules.whenScheduleModeReady(), "api");
  assert.equal(schedules.findScheduleById(500)?.courseName, "코스5");

  await authApi.logout();
  assert.equal(schedules.findScheduleById(500), undefined, "로그아웃하면 이전 계정 목록을 비운다");

  auth.saveAuthSession(sessionFor(6));
  assert.equal(await schedules.whenScheduleModeReady(), "api");
  assert.equal(schedules.findScheduleById(500), undefined);
  assert.equal(schedules.findScheduleById(600)?.courseName, "코스6");
});

test("계정이 바뀌면 진행 중 등산을 비우고, 다른 계정의 휴대폰 저장본은 쓰지 않는다", () => {
  auth.saveAuthSession(sessionFor(6));
  sessions.startHikeSession(scheduleFor(6), "1", true,
    { hikeRecordId: 61, status: "IN_PROGRESS", startedAt: "2026-12-14T08:00:00+09:00", endedAt: null,
      traveledPath: [[126.98, 37.66]], traveledDistanceMeters: 0, actualDurationSeconds: null, coursePath: [], courseDistanceMeters: null });
  assert.equal(sessions.getHikeSession()?.hikeRecordId, 61);
  assert.equal(snapshot.loadHikeSnapshot()?.hikeRecordId, 61);

  auth.saveAuthSession(sessionFor(7));
  assert.equal(sessions.getHikeSession(), null, "새 계정 화면에는 이전 계정의 등산이 없다");
  assert.equal(snapshot.loadHikeSnapshot(), null, "다른 계정이 남긴 저장본은 쓰지 않는다");

  auth.saveAuthSession(sessionFor(6));
  assert.equal(snapshot.loadHikeSnapshot()?.hikeRecordId, 61, "같은 계정으로 돌아오면 저장본을 이어 쓴다");
});

test("로그아웃하면 진행 중 등산 저장본을 지운다", async () => {
  auth.saveAuthSession(sessionFor(6));
  assert.ok(memory.has("trail-map.hike-session"));
  await authApi.logout();
  assert.equal(memory.has("trail-map.hike-session"), false);
});

test("하산 중 화면에도 지도 레이어 버튼을 둔다", () => {
  const source = readFileSync(new URL("../src/pages/HikeDescentPage/HikeDescentPage.tsx", import.meta.url), "utf8");
  assert.match(source, /<MapLayerAction map=\{map\} \/>/);
  assert.match(source, /onMapReady=\{setMap\}/);
});

test("회원 탈퇴는 서버에 요청하고, 성공하면 로그인 정보와 이 기기의 저장본 · 대기열을 지운다", async () => {
  auth.saveAuthSession(sessionFor(8));
  memory.set("trail-map.hike-pending-actions", JSON.stringify([{ hikeRecordId: 81, descend: true }]));
  memory.set("trail-map.hike-positions.81", JSON.stringify([{ lng: 126.98, lat: 37.66 }]));
  memory.set("trail-map.hike-session", JSON.stringify({ hikeRecordId: 81 }));

  withdrawFails = true;
  await assert.rejects(authApi.withdraw(), /탈퇴 실패/);
  assert.equal(auth.getAuthSession()?.user.userId, 8, "실패하면 로그인 상태를 유지한다");
  assert.ok(memory.has("trail-map.hike-pending-actions"), "실패하면 대기열도 남긴다");

  withdrawFails = false;
  await authApi.withdraw();
  assert.deepEqual(requests.at(-1), { url: "http://localhost:8080/api/v1/users/me", method: "DELETE", token: "8" });
  assert.equal(auth.getAuthSession(), null);
  assert.equal(memory.has("trail-map.auth-session"), false);
  assert.equal(memory.has("trail-map.hike-pending-actions"), false);
  assert.equal(memory.has("trail-map.hike-positions.81"), false);
  assert.equal(memory.has("trail-map.hike-session"), false);
});

test("계정 메뉴는 로그아웃과 회원 탈퇴이고, 탈퇴는 확인 창을 거친다", () => {
  const source = readFileSync(new URL("../src/pages/HikeCalendarPage/components/NicknameCard.tsx", import.meta.url), "utf8");
  const menu = source.slice(source.indexOf('role="menu"'), source.indexOf("</div>}", source.indexOf('role="menu"')));
  assert.match(menu, />로그아웃</);
  assert.match(menu, />회원 탈퇴</);
  assert.doesNotMatch(menu, /이름 바꾸기/);
  assert.match(source, /<ConfirmOverlay title="회원 탈퇴할까요\?"/);
});
