import { useEffect, useState } from "react";
import { HIKE_RECORD_ERROR, HikeRecordApiError, MAX_POSITIONS_PER_REQUEST, sendHikePositions, type HikePosition } from "../api/hikeRecordApi.ts";
import { getHikeSession, recordHikePosition, setHikeTraveledMeters } from "../store/hikeSessionStore.ts";
import { pointAlongRoute } from "../utils/hikeNavigation.ts";
import type { LngLat } from "../types/hike";
import { isPathPosition, pathLengthMeters } from "../utils/hikeTracking.ts";

/** 모은 위치를 이 간격마다 보낸다. */
const FLUSH_INTERVAL_MS = 15_000;
/** 간격을 기다리지 않고 바로 보낼 위치 수 */
const FLUSH_AT_COUNT = 20;
const WATCH_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 };

export type HikeTrackingIssue = "denied" | "unavailable";

/** 시연 모드: 이 간격마다 코스를 따라 이만큼 전진한다. */
export const DEMO_STEP_MS = 1_500;
export const DEMO_STEP_METERS = 20;

/**
 * 시연 모드의 다음 위치. 지금 진행 거리(코스에 들어오기 전이면 0)에서 DEMO_STEP_METERS만큼 앞의 코스 지점이다.
 * 이미 코스 끝(등산 중이면 정상, 하산 중이면 출발점)이면 undefined
 */
export function nextDemoPosition(route: LngLat[], alongMeters: number) {
  const total = pathLengthMeters(route);
  if (route.length < 2 || alongMeters >= total - 1) return undefined;
  return pointAlongRoute(route, Math.min(total, alongMeters + DEMO_STEP_METERS));
}

// 아직 보내지 못한 위치. 전송 실패·오프라인·새로고침에도 남도록 기록별로 localStorage에 같이 둔다.
let queue: { hikeRecordId: number; positions: HikePosition[] } | null = null;
let sending: Promise<void> | null = null;

function storageKey(hikeRecordId: number) {
  return `trail-map.hike-positions.${hikeRecordId}`;
}

function queueFor(hikeRecordId: number) {
  if (queue?.hikeRecordId === hikeRecordId) return queue;
  let positions: HikePosition[] = [];
  try {
    const raw = window.localStorage.getItem(storageKey(hikeRecordId));
    if (raw) positions = JSON.parse(raw) as HikePosition[];
  } catch { /* 저장소를 못 쓰면 메모리에만 둔다. */ }
  queue = { hikeRecordId, positions: Array.isArray(positions) ? positions : [] };
  return queue;
}

/** 회원 탈퇴: 이 기기에 남은 위치 대기열을 모두 버린다. 탈퇴한 계정으로는 다시 보낼 수 없기 때문이다. */
export function discardHikePositionQueues() {
  queue = null;
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
      .filter((key): key is string => key?.startsWith("trail-map.hike-positions.") ?? false);
    keys.forEach(key => window.localStorage.removeItem(key));
  } catch { /* 저장소를 못 쓰면 메모리 큐만 비운다. */ }
}

function saveQueue(target: { hikeRecordId: number; positions: HikePosition[] }) {
  try {
    if (target.positions.length) window.localStorage.setItem(storageKey(target.hikeRecordId), JSON.stringify(target.positions));
    else window.localStorage.removeItem(storageKey(target.hikeRecordId));
  } catch { /* 메모리 큐는 그대로 남는다. */ }
}

/** 다시 보내도 받아 주지 않는 요청(종료된 기록, 없는 기록, 잘못된 위치)이면 버린다. */
function isRejected(error: unknown) {
  return error instanceof HikeRecordApiError
    && (error.code === HIKE_RECORD_ERROR.recordAlreadyCompleted || error.status === 400 || error.status === 404);
}

/** 모아 둔 위치를 모두 보낸다. 실패하면 남은 위치를 그대로 두고 오류를 던진다. */
export function flushHikePositions(hikeRecordId: number): Promise<void> {
  if (sending) return sending.catch(() => undefined).then(() => flushHikePositions(hikeRecordId));
  sending = (async () => {
    const target = queueFor(hikeRecordId);
    while (target.positions.length) {
      const batch = target.positions.slice(0, MAX_POSITIONS_PER_REQUEST);
      try {
        const result = await sendHikePositions(hikeRecordId, batch);
        setHikeTraveledMeters(hikeRecordId, result.traveledDistanceMeters);
      } catch (error) {
        if (!isRejected(error)) throw error;
      }
      target.positions = target.positions.slice(batch.length);
      saveQueue(target);
    }
  })().finally(() => { sending = null; });
  return sending;
}

/**
 * 등산 중·하산 중 화면에서 GPS 위치를 계속 받아 지도에 표시하고, 묶어서 등산 기록 API로 보낸다.
 * 기록 번호가 없으면(예시 데이터 모드) 위치를 받지 않는다. 위치를 못 받는 동안의 상태를 돌려준다.
 * demoRoute가 있으면(시연 모드) GPS 대신 그 경로(진행 방향 코스)를 따라 DEMO_STEP_MS마다 전진한다.
 */
export function useHikeTracking(hikeRecordId?: number, paused = false, demoRoute?: LngLat[]) {
  const [issue, setIssue] = useState<HikeTrackingIssue | null>(null);

  useEffect(() => {
    if (hikeRecordId === undefined || paused) {
      queueMicrotask(() => setIssue(null));
      return;
    }
    const flushQuietly = () => { void flushHikePositions(hikeRecordId).catch(() => { /* 다음 간격에 다시 보낸다. */ }); };
    // 지난번에 보내지 못한 위치부터 보낸다.
    flushQuietly();
    const timer = window.setInterval(flushQuietly, FLUSH_INTERVAL_MS);
    window.addEventListener("online", flushQuietly);

    let previous: LngLat | undefined = getHikeSession()?.traveledPath.at(-1);
    const receive = (point: LngLat, timestamp: number, accuracy: number) => {
      setIssue(null);
      const keep = isPathPosition(previous, point, accuracy);
      recordHikePosition(point, keep);
      if (!keep) return;
      previous = point;
      const target = queueFor(hikeRecordId);
      target.positions.push({ longitude: point[0], latitude: point[1],
        recordedAt: new Date(timestamp).toISOString(), accuracyMeters: accuracy });
      saveQueue(target);
      if (target.positions.length >= FLUSH_AT_COUNT) flushQuietly();
    };

    let watchId: number | undefined;
    let demoTimer: number | undefined;
    if (demoRoute) {
      // 시연 모드: 실제 위치와 관계없이 코스를 따라 조금씩 전진한 위치를 받은 것처럼 기록한다.
      const step = () => {
        const session = getHikeSession();
        const along = session?.reachedCourse ? session.courseProgress?.alongMeters ?? 0 : 0;
        const point = nextDemoPosition(demoRoute, along);
        if (point) receive(point, Date.now(), 5);
      };
      step();
      demoTimer = window.setInterval(step, DEMO_STEP_MS);
    } else if ("geolocation" in navigator) {
      watchId = navigator.geolocation.watchPosition(({ coords, timestamp }) => receive([coords.longitude, coords.latitude], timestamp, coords.accuracy),
        error => setIssue(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable"), WATCH_OPTIONS);
    } else {
      queueMicrotask(() => setIssue("unavailable"));
    }

    return () => {
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
      if (demoTimer !== undefined) window.clearInterval(demoTimer);
      window.clearInterval(timer);
      window.removeEventListener("online", flushQuietly);
      flushQuietly();
    };
  }, [hikeRecordId, paused, demoRoute]);

  return issue;
}
