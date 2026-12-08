// REC-04 내 등산 기록 탭: 기간(주·월·년·전체)별 합계와 막대그래프 칸을 계산한다.
// 날짜는 기기 시간대(한국 사용자 기준) 날짜로 나눈다. 주는 월요일에 시작한다.

export type RecordPeriod = "week" | "month" | "year" | "all";

/** 목록·합계에 쓰는 완료한 등산 한 건 */
export type RecordSummary = {
  hikeRecordId: number;
  /** 일정 날짜 YYYY-MM-DD (기록 상세 주소에 씀) */
  scheduleDate: string;
  mountainName: string;
  courseName: string;
  startedAt: string;
  traveledDistanceMeters: number | null;
  actualDurationSeconds: number | null;
};

export type ChartBucket = { label: string; km: number };

export const PERIOD_LABELS: Record<RecordPeriod, string> = { week: "주", month: "월", year: "년", all: "전체" };
const CHART_TITLE: Record<RecordPeriod, string> = { week: "요일별", month: "주별", year: "월별", all: "연도별" };
const ACTIVE_UNIT: Record<RecordPeriod, string> = { week: "일", month: "주", year: "월", all: "연" };
const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** 월요일 0 … 일요일 6 */
const weekdayIndex = (date: Date) => (date.getDay() + 6) % 7;

/** 기간의 시작(포함)과 끝(제외). 전체는 null */
export function periodRange(period: RecordPeriod, now: Date): { start: Date; end: Date } | null {
  const today = startOfDay(now);
  if (period === "week") {
    const start = new Date(today);
    start.setDate(today.getDate() - weekdayIndex(today));
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    return { start, end };
  }
  if (period === "month") return { start: new Date(today.getFullYear(), today.getMonth(), 1), end: new Date(today.getFullYear(), today.getMonth() + 1, 1) };
  if (period === "year") return { start: new Date(today.getFullYear(), 0, 1), end: new Date(today.getFullYear() + 1, 0, 1) };
  return null;
}

/** 지금(now)에서 offset만큼 앞뒤로 옮긴 기준 날짜. -1이면 전 주 · 전 월 · 전년도. 전체 기간은 옮기지 않는다. */
export function shiftedAnchor(period: RecordPeriod, now: Date, offset: number): Date {
  if (!offset || period === "all") return now;
  const day = startOfDay(now);
  if (period === "week") return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset * 7);
  if (period === "month") return new Date(day.getFullYear(), day.getMonth() + offset, 1);
  return new Date(day.getFullYear() + offset, 0, 1);
}

/** 이 기간보다 앞에 기록이 있는지 (이전 기간 버튼을 켤지) */
export function hasRecordsBefore(records: readonly RecordSummary[], period: RecordPeriod, anchor: Date) {
  const range = periodRange(period, anchor);
  return !!range && records.some(record => new Date(record.startedAt) < range.start);
}

/** 합계 위에 보여 줄 기간 이름 (예: 2026년, 2026년 12월, 12월 1일 ~ 12월 7일, 전체 기간) */
export function periodTitle(period: RecordPeriod, now: Date) {
  const range = periodRange(period, now);
  if (!range) return "전체 기간";
  if (period === "year") return `${range.start.getFullYear()}년`;
  if (period === "month") return `${range.start.getFullYear()}년 ${range.start.getMonth() + 1}월`;
  const last = new Date(range.end);
  last.setDate(last.getDate() - 1);
  const md = (date: Date) => `${date.getMonth() + 1}월 ${date.getDate()}일`;
  return `${md(range.start)} ~ ${md(last)}`;
}

export function recordsInPeriod(records: readonly RecordSummary[], period: RecordPeriod, now: Date) {
  const range = periodRange(period, now);
  if (!range) return [...records];
  return records.filter(record => {
    const started = new Date(record.startedAt);
    return started >= range.start && started < range.end;
  });
}

export function periodTotals(records: readonly RecordSummary[]) {
  const meters = records.reduce((sum, record) => sum + (record.traveledDistanceMeters ?? 0), 0);
  const seconds = records.reduce((sum, record) => sum + (record.actualDurationSeconds ?? 0), 0);
  return { km: Math.round(meters / 100) / 10, count: records.length, seconds };
}

/** 79:45:00 처럼 시간이 24를 넘어도 그대로 센다 */
export function formatTotalTime(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${Math.floor(total / 3600)}:${pad(Math.floor(total % 3600 / 60))}:${pad(total % 60)}`;
}

/** 막대그래프 칸: 주 → 요일 7칸, 월 → 주차(1~7일이 1주), 년 → 1~12월, 전체 → 첫 기록 연도부터 올해까지 */
export function chartBuckets(records: readonly RecordSummary[], period: RecordPeriod, now: Date): ChartBucket[] {
  const kmOf = (record: RecordSummary) => (record.traveledDistanceMeters ?? 0) / 1000;
  let labels: string[];
  let indexOf: (date: Date) => number;
  if (period === "week") {
    labels = WEEKDAYS;
    indexOf = weekdayIndex;
  } else if (period === "month") {
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    labels = Array.from({ length: Math.ceil(days / 7) }, (_, index) => `${index + 1}주`);
    indexOf = date => Math.floor((date.getDate() - 1) / 7);
  } else if (period === "year") {
    labels = Array.from({ length: 12 }, (_, index) => String(index + 1));
    indexOf = date => date.getMonth();
  } else {
    const years = records.map(record => new Date(record.startedAt).getFullYear());
    const first = Math.min(now.getFullYear(), ...years);
    labels = Array.from({ length: now.getFullYear() - first + 1 }, (_, index) => String(first + index));
    indexOf = date => date.getFullYear() - first;
  }
  const buckets = labels.map(label => ({ label, km: 0 }));
  for (const record of recordsInPeriod(records, period, now)) {
    const bucket = buckets[indexOf(new Date(record.startedAt))];
    if (bucket) bucket.km += kmOf(record);
  }
  return buckets.map(bucket => ({ ...bucket, km: Math.round(bucket.km * 10) / 10 }));
}

/** 산행한 칸만으로 낸 평균(km). 산행이 없으면 null */
export function activeAverage(buckets: readonly ChartBucket[]) {
  const active = buckets.filter(bucket => bucket.km > 0);
  if (!active.length) return null;
  return Math.round(active.reduce((sum, bucket) => sum + bucket.km, 0) / active.length * 10) / 10;
}

/** 세로축 위쪽 끝: 0 · 절반 · 끝 세 눈금이 깔끔한 수가 되게 올린다 (72 → 80) */
export function chartTop(maxKm: number) {
  if (maxKm <= 0) return 10;
  const half = maxKm / 2;
  const magnitude = 10 ** Math.floor(Math.log10(half));
  // 0.6 × 0.1처럼 소수를 곱하면 0.6000000000000001 같은 오차가 남아 눈금 글자에 그대로 보이므로 유효숫자로 정리한다.
  const clean = (value: number) => Number(value.toPrecision(12));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(value => clean(value * magnitude)).find(value => value >= half) ?? clean(10 * magnitude);
  return clean(step * 2);
}

/** 133시간 55분 (분은 버림이 아니라 반올림) */
export function formatHoursMinutes(seconds: number) {
  const minutes = Math.max(0, Math.round(seconds / 60));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

export type MonthGroup = { key: string; label: string; records: RecordSummary[]; km: number };

/** 기록 목록을 달별로 묶는다. 최신 달·최신 기록이 먼저. 올해가 아닌 달은 연도를 붙인다 (2025년 12월). */
export function groupByMonth(records: readonly RecordSummary[], now: Date): MonthGroup[] {
  const groups = new Map<string, MonthGroup>();
  const sorted = [...records].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  for (const record of sorted) {
    const started = new Date(record.startedAt);
    const key = `${started.getFullYear()}-${String(started.getMonth() + 1).padStart(2, "0")}`;
    const label = started.getFullYear() === now.getFullYear() ? `${started.getMonth() + 1}월` : `${started.getFullYear()}년 ${started.getMonth() + 1}월`;
    const group = groups.get(key) ?? { key, label, records: [], km: 0 };
    group.records.push(record);
    group.km += (record.traveledDistanceMeters ?? 0) / 1000;
    groups.set(key, group);
  }
  return [...groups.values()].map(group => ({ ...group, km: Math.round(group.km * 10) / 10 }));
}

export function chartTitle(period: RecordPeriod) {
  return `${CHART_TITLE[period]} 산행 거리`;
}

export function averageLabel(period: RecordPeriod, average: number | null) {
  return average === null ? "" : `활동 ${ACTIVE_UNIT[period]} 평균 ${average} km`;
}
