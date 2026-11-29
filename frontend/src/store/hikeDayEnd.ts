import { useEffect } from "react";
import { fetchHikeRecord } from "../api/hikeRecordApi.ts";
import { toLocalDateKey } from "../utils/dateTime.ts";
import { finishHikeSession, getHikeSession, type HikeSession } from "./hikeSessionStore.ts";

// 「등산 종료」를 누르지 않은 등산은 일정 날 24시가 지나면 끝난다.
// 서버가 0시에 기록을 종료하고(HikeRecordAutoFinisher), 화면을 켜 둔 기기는 서버가 종료한 기록으로 완료 상태를 맞춘다.

const CHECK_INTERVAL_MS = 60_000;

/** 일정 날짜가 지난 진행 중(등산 중·하산 중) 등산인지 */
export function isPastHikeDay(session: Pick<HikeSession, "phase" | "schedule"> | null, now = new Date()) {
  return !!session && session.phase !== "complete" && session.schedule.date < toLocalDateKey(now);
}

/**
 * 날짜가 지난 진행 중 등산을 끝낸다. 기록 API 등산은 서버가 종료한 기록(종료 시각·소요 시간)을 받아 쓰고,
 * 서버가 아직 종료하지 않았거나 통신이 끊겼으면 다음 확인 때 다시 본다. 끝냈으면 true.
 */
export async function finishPastHikeDay(now = new Date()) {
  const session = getHikeSession();
  if (!session || !isPastHikeDay(session, now)) return false;
  if (session.hikeRecordId === undefined) {
    finishHikeSession();
    return true;
  }
  const record = await fetchHikeRecord(session.hikeRecordId).catch(() => null);
  const current = getHikeSession();
  if (record?.status !== "COMPLETED" || current?.hikeRecordId !== record.hikeRecordId || current.phase === "complete") return false;
  finishHikeSession(record);
  return true;
}

/** 화면이 켜져 있는 동안 1분마다 확인한다. onFinished는 바뀌지 않는 함수로 넘긴다. */
export function useFinishPastHikeDay(onFinished?: () => void) {
  useEffect(() => {
    let cancelled = false;
    const check = () => { void finishPastHikeDay().then(finished => { if (finished && !cancelled) onFinished?.(); }); };
    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [onFinished]);
}
