import { useSyncExternalStore } from "react";
import {
  createHikeSchedule, deleteHikeSchedule, fetchHikeSchedules, HikeScheduleApiError, toBackendCourseId, updateHikeSchedule,
} from "../api/hikeScheduleApi";
import { sampleSchedules, toDateKey } from "../api/hikeMock";
import type { HikeSchedule } from "../types/hike";
import { getAuthSession, onAuthUserChange } from "./authStore";
import { loadScheduleCache, saveScheduleCache } from "./scheduleCache";

// 화면 사이에서 일정 변경을 공유하는 저장소.
// 앱이 켜질 때 백엔드에 한 번 물어봐서, 응답하면 일정 API로 저장·조회하고(api)
// 응답하지 않으면 예시 일정으로 동작한다(mock). mock에서는 새로고침하면 예시 일정으로 돌아간다.
// 통신이 끊겨 응답하지 않을 때 이 계정의 일정을 받아 둔 적이 있으면 그 목록을 보여 주고(offline),
// 일정 저장·삭제는 막는다. 통신이 다시 연결되면 서버에서 다시 불러와 api로 돌아간다.

export type HikeScheduleMode = "checking" | "api" | "offline" | "mock";

/** 백엔드가 이 시간 안에 응답하지 않으면 예시 일정으로 동작한다. */
const PROBE_TIMEOUT_MS = 2_500;
/** 서버 조회 기간 제한(366일) 안에서 지난 6개월 ~ 앞으로 6개월 일정을 불러온다. */
const PAST_DAYS = 180;
const FUTURE_DAYS = 185;

/** savedAt: offline에서 보여 주는 일정을 서버에서 받은 시각 */
type State = { mode: HikeScheduleMode; schedules: readonly HikeSchedule[]; savedAt?: string };

let state: State = { mode: "checking", schedules: [] };
const listeners = new Set<() => void>();

function setState(next: Partial<State>) {
  state = { ...state, ...next };
  if (next.schedules) state = { ...state, schedules: [...next.schedules].sort((a, b) => a.date.localeCompare(b.date)) };
  // 서버와 맞춰진 목록만 저장한다.
  if (state.mode === "api" && (next.schedules || next.mode)) saveScheduleCache(getAuthSession()?.user.userId, state.schedules);
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function dateOffset(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

let started = false;
let listeningOnline = false;
/** 계정이 바뀔 때마다 늘린다. 이전 계정으로 보낸 요청의 응답이 늦게 와도 새 계정의 목록에 섞지 않는다. */
let generation = 0;

/** 처음 불러온 기간 밖이어서 따로 불러온 달 (YYYY-MM). 전체 일정을 다시 받으면 비운다. */
const loadedMonths = new Set<string>();
const loadingMonths = new Map<string, Promise<void>>();

/** 통신이 끊겨 서버에 닿지 못했으면 이 계정의 저장본으로, 아니면(백엔드 없음·로그인 안 함) 예시 일정으로 동작한다. */
function fallBack(error: unknown) {
  const cache = error instanceof HikeScheduleApiError && error.kind === "network"
    ? loadScheduleCache(getAuthSession()?.user.userId) : null;
  if (cache) setState({ mode: "offline", schedules: cache.schedules, savedAt: cache.savedAt });
  else setState({ mode: "mock", schedules: sampleSchedules });
}

/** offline에서 서버에 다시 닿으면 api로 돌아간다. 닿지 못하면 network 오류를 던진다. */
async function reconnect() {
  const current = generation;
  const schedules = await fetchHikeSchedules(dateOffset(-PAST_DAYS), dateOffset(FUTURE_DAYS));
  if (current !== generation) return;
  loadedMonths.clear();
  setState({ mode: "api", schedules, savedAt: undefined });
}

/**
 * 처음 불러온 기간(지난 6개월 ~ 앞으로 6개월) 밖의 달이면 그 달 일정을 서버에서 불러와 합친다.
 * 캘린더에서 달을 넘길 때와 오래된 등산 기록을 열 때 쓴다. 이 기간 밖 일정은 기록 요약도 없어 캘린더에 완료 표시가 되지 않는다.
 * api 모드가 아니거나 이미 불러온 달이면 아무것도 하지 않는다. month는 Date 또는 `YYYY-MM-DD`.
 */
export async function loadSchedulesForMonth(month: Date | string) {
  const key = typeof month === "string" ? month.slice(0, 7) : toDateKey(month).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(key)) return;
  if (await whenScheduleModeReady() !== "api") return;
  const [year, monthNumber] = key.split("-").map(Number);
  const from = `${key}-01`;
  const to = toDateKey(new Date(year, monthNumber, 0));
  if (from >= dateOffset(-PAST_DAYS) && to <= dateOffset(FUTURE_DAYS)) return;
  if (loadedMonths.has(key)) return;
  const loading = loadingMonths.get(key);
  if (loading) return loading;
  const current = generation;
  const task = fetchHikeSchedules(from, to).then(fresh => {
    if (current !== generation || state.mode !== "api") return;
    loadedMonths.add(key);
    setState({ schedules: [...state.schedules.filter(item => item.date < from || item.date > to), ...fresh] });
  }).finally(() => { loadingMonths.delete(key); });
  loadingMonths.set(key, task);
  return task;
}

/** 백엔드 연결 여부를 확인하고 일정을 불러온다. 처음 구독할 때 한 번만 실행된다. */
function start() {
  if (started) return;
  started = true;
  const current = generation;
  fetchHikeSchedules(dateOffset(-PAST_DAYS), dateOffset(FUTURE_DAYS), PROBE_TIMEOUT_MS)
    .then(schedules => { if (current === generation) setState({ mode: "api", schedules }); })
    .catch(error => { if (current === generation) fallBack(error); });
  if (typeof window !== "undefined" && !listeningOnline) {
    listeningOnline = true;
    window.addEventListener("online", () => { if (state.mode === "offline") reconnect().catch(() => {}); });
  }
}

export function useHikeSchedules() {
  start();
  return useSyncExternalStore(subscribe, () => state.schedules);
}

export function useHikeScheduleMode() {
  start();
  return useSyncExternalStore(subscribe, () => state.mode);
}

/** offline이면 보여 주는 일정을 서버에서 받은 시각, 아니면 undefined */
export function useScheduleSavedAt() {
  start();
  return useSyncExternalStore(subscribe, () => state.mode === "offline" ? state.savedAt : undefined);
}

/** 백엔드 연결 확인이 끝나면 api·offline·mock 중 하나를 돌려준다. */
export function whenScheduleModeReady() {
  start();
  if (state.mode !== "checking") return Promise.resolve(state.mode);
  return new Promise<HikeScheduleMode>(resolve => {
    const unsubscribe = subscribe(() => {
      if (state.mode === "checking") return;
      unsubscribe();
      resolve(state.mode);
    });
  });
}

export function findScheduleById(scheduleId: number) {
  return state.schedules.find(schedule => schedule.scheduleId === scheduleId);
}

export function findSchedule(date: string) {
  return state.schedules.find(schedule => schedule.date === date);
}

function replaceLocal(saved: HikeSchedule, previousDate?: string) {
  setState({ schedules: [...state.schedules.filter(item => item.date !== saved.date && item.date !== previousDate), saved] });
}

export type SaveScheduleOptions = {
  /** 이 날짜에 있던 일정을 옮기는 수정이면 그 날짜 */
  previousDate?: string;
  /** 같은 날짜의 다른 일정을 대체한다 (대체 확인 후) */
  replaceExisting?: boolean;
};

/**
 * 일정을 저장한다. 같은 날짜에는 일정 1개만 두므로 그 날짜의 기존 일정은 대체된다.
 * api 모드에서 같은 날짜에 일정이 있으면 HikeScheduleApiError("conflict")를 던지고, 화면은 대체 확인 후 replaceExisting으로 다시 부른다.
 */
export async function saveSchedule(schedule: HikeSchedule, { previousDate, replaceExisting = false }: SaveScheduleOptions = {}) {
  // 초기 조회가 끝나기 전에 실제 일정이 로컬 예시로 저장되는 것을 막는다.
  await whenScheduleModeReady();
  // 오프라인 저장본은 서버와 다를 수 있어 화면에서만 바꾸지 않는다. 다시 연결되면 저장한다.
  if (state.mode === "offline") await reconnect();
  if (schedule.courseId.startsWith("db-")) {
    toBackendCourseId(schedule.courseId);
    if (state.mode !== "api") {
      // 실제 코스는 API에만 저장한다. 서버가 복구되면 같은 입력으로 다시 시도할 수 있다.
      const schedules = await fetchHikeSchedules(dateOffset(-PAST_DAYS), dateOffset(FUTURE_DAYS));
      loadedMonths.clear();
      setState({ mode: "api", schedules });
    }
  }
  if (state.mode !== "api") {
    replaceLocal(schedule, previousDate);
    return schedule;
  }
  const existing = previousDate ? findSchedule(previousDate) : undefined;
  const scheduleId = schedule.scheduleId ?? existing?.scheduleId;
  const saved = scheduleId === undefined
    ? await createHikeSchedule(schedule, replaceExisting)
    : await updateHikeSchedule(scheduleId, schedule, replaceExisting);
  replaceLocal(saved, previousDate);
  return saved;
}

/** api 모드에서 그 날짜 일정을 서버에서 다시 불러온다. 다른 곳에서 만든 일정과 겹쳤을 때(409) 화면에 보여 주기 위해 쓴다. */
export async function refreshScheduleOn(date: string) {
  if (state.mode !== "api") return findSchedule(date);
  const [fresh] = await fetchHikeSchedules(date, date);
  setState({ schedules: [...state.schedules.filter(item => item.date !== date), ...(fresh ? [fresh] : [])] });
  return fresh;
}

export async function deleteSchedule(target: HikeSchedule) {
  // 통신이 끊겨 저장해 둔 일정을 보여 주는 중이면 먼저 서버에 다시 연결한다 (실패하면 예외로 알린다).
  if (state.mode === "offline") await reconnect();
  if (target.scheduleId === undefined) {
    if (!state.schedules.includes(target)) return "alreadyDeleted";
    setState({ schedules: state.schedules.filter(schedule => schedule !== target) });
    return "deleted";
  }

  const result = await deleteHikeSchedule(target.scheduleId);
  setState({ schedules: state.schedules.filter(schedule => schedule.scheduleId !== target.scheduleId) });
  return result;
}

/** 로그아웃하거나 다른 계정으로 바뀌면 이전 계정의 일정·기록을 비우고, 다음에 화면이 쓸 때 새 계정으로 다시 불러온다. */
onAuthUserChange(() => {
  generation += 1;
  started = false;
  loadedMonths.clear();
  loadingMonths.clear();
  state = { mode: "checking", schedules: [] };
  listeners.forEach(listener => listener());
});
