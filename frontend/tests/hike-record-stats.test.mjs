import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeAverage, chartBuckets, chartTop, formatHoursMinutes, formatTotalTime, groupByMonth, hasRecordsBefore, periodTitle, periodTotals,
  recordsInPeriod, shiftedAnchor,
} from "../src/utils/hikeRecordStats.ts";

// REC-04 내 등산 기록 탭: 기간별 합계와 막대그래프 칸
const now = new Date(2026, 11, 3, 10, 0);          // 2026-12-03(목)
const rec = (id, date, km, minutes) => ({
  hikeRecordId: id, scheduleDate: date, mountainName: "북한산", courseName: "백운대 코스",
  startedAt: new Date(`${date}T08:00:00`).toISOString(), traveledDistanceMeters: km * 1000, actualDurationSeconds: minutes * 60,
});
const records = [
  rec(1, "2026-12-01", 4.5, 130),   // 이번 주 화요일 (이번 주는 11/30 월요일 시작)
  rec(2, "2026-11-29", 3.2, 100),   // 지난주 일요일
  rec(3, "2026-09-12", 72, 2400),
  rec(4, "2026-08-02", 8, 300),
  rec(5, "2025-10-04", 5, 200),
];

test("기간마다 그 기간에 시작한 기록만 센다 (주는 월요일 시작)", () => {
  assert.deepEqual(recordsInPeriod(records, "week", now).map(r => r.hikeRecordId), [1]);
  assert.deepEqual(recordsInPeriod(records, "month", now).map(r => r.hikeRecordId), [1]);
  assert.deepEqual(recordsInPeriod(records, "year", now).map(r => r.hikeRecordId), [1, 2, 3, 4]);
  assert.equal(recordsInPeriod(records, "all", now).length, 5);
});

test("합계: 거리 km(소수 1자리) · 산행 수 · 시간(24시간을 넘어도 그대로)", () => {
  const totals = periodTotals(recordsInPeriod(records, "year", now));
  assert.deepEqual({ km: totals.km, count: totals.count }, { km: 87.7, count: 4 });
  assert.equal(formatTotalTime(totals.seconds), "48:50:00");
  assert.equal(formatTotalTime(4785 * 60), "79:45:00");
});

test("막대그래프 칸: 주는 요일, 월은 주차, 년은 1~12월, 전체는 첫 기록 연도부터", () => {
  const week = chartBuckets(records, "week", now);
  assert.deepEqual(week.map(b => b.label), ["월", "화", "수", "목", "금", "토", "일"]);
  assert.deepEqual([week[0].km, week[1].km], [0, 4.5]);
  const month = chartBuckets(records, "month", now);
  assert.deepEqual(month.map(b => b.label), ["1주", "2주", "3주", "4주", "5주"]);
  const year = chartBuckets(records, "year", now);
  assert.equal(year.length, 12);
  assert.deepEqual([year[7].km, year[8].km, year[10].km, year[11].km], [8, 72, 3.2, 4.5]);
  const all = chartBuckets(records, "all", now);
  assert.deepEqual(all.map(b => `${b.label}:${b.km}`), ["2025:5", "2026:87.7"]);
});

test("활동 평균은 산행한 칸만으로, 세로축 끝은 깔끔한 수로 올린다", () => {
  assert.equal(activeAverage(chartBuckets(records, "year", now)), 21.9);
  assert.equal(activeAverage([{ label: "1", km: 0 }]), null);
  assert.equal(chartTop(72), 80);
  assert.equal(chartTop(4.5), 5);
  assert.equal(chartTop(1.2), 1.2, "소수 곱셈 오차(1.2000000000000002)가 눈금에 보이지 않는다");
  assert.equal(chartTop(1.2) / 2, 0.6);
  assert.equal(chartTop(0.35), 0.4);
  assert.equal(chartTop(0), 10);
});

test("합계 위 기간 이름", () => {
  assert.equal(periodTitle("year", now), "2026년");
  assert.equal(periodTitle("month", now), "2026년 12월");
  assert.equal(periodTitle("week", now), "11월 30일 ~ 12월 6일");
  assert.equal(periodTitle("all", now), "전체 기간");
});

test("전 주 · 전 월 · 전년도로 옮기면 그 기간의 기록과 제목을 보여 준다", () => {
  const records = [rec(1, "2026-11-28", 3.7, 160), rec(2, "2026-11-04", 5.1, 180), rec(3, "2025-10-12", 2.5, 80), rec(4, "2026-12-01", 1.8, 90)];
  const lastWeek = shiftedAnchor("week", now, -1);
  assert.equal(periodTitle("week", lastWeek), "11월 23일 ~ 11월 29일");
  assert.deepEqual(recordsInPeriod(records, "week", lastWeek).map(record => record.hikeRecordId), [1]);
  const lastMonth = shiftedAnchor("month", now, -1);
  assert.equal(periodTitle("month", lastMonth), "2026년 11월");
  assert.deepEqual(recordsInPeriod(records, "month", lastMonth).map(record => record.hikeRecordId), [1, 2]);
  assert.equal(chartBuckets(records, "month", lastMonth).length, 5);
  const lastYear = shiftedAnchor("year", now, -1);
  assert.equal(periodTitle("year", lastYear), "2025년");
  assert.deepEqual(recordsInPeriod(records, "year", lastYear).map(record => record.hikeRecordId), [3]);
  assert.equal(shiftedAnchor("month", new Date(2026, 2, 31), -1).getMonth(), 1, "3월 31일에서 전 월은 2월");
  assert.equal(shiftedAnchor("all", now, -3), now);
});

test("첫 기록보다 앞 기간으로는 넘어가지 않는다", () => {
  const records = [rec(1, "2026-11-28", 3.7, 160), rec(3, "2025-10-12", 2.5, 80)];
  assert.equal(hasRecordsBefore(records, "year", now), true);
  assert.equal(hasRecordsBefore(records, "year", shiftedAnchor("year", now, -1)), false);
  assert.equal(hasRecordsBefore(records, "all", now), false);
});

test("요약 타일: 총 시간은 시간·분으로", () => {
  assert.deepEqual(formatHoursMinutes(2930 * 60), { hours: 48, minutes: 50 });
});

test("기록 목록은 달별로 묶고 최신 달·최신 기록이 먼저, 지난해 달에는 연도를 붙인다", () => {
  const groups = groupByMonth(records, now);
  assert.deepEqual(groups.map(g => g.label), ["12월", "11월", "9월", "8월", "2025년 10월"]);
  assert.deepEqual(groups.map(g => g.km), [4.5, 3.2, 72, 8, 5]);
  const twoInMonth = groupByMonth([rec(7, "2026-11-01", 2, 60), rec(8, "2026-11-22", 3, 90)], now);
  assert.deepEqual(twoInMonth[0].records.map(r => r.hikeRecordId), [8, 7]);
  assert.equal(twoInMonth[0].km, 5);
});
