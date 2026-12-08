import { useEffect, useMemo, useState } from "react";
import { fetchCompletedHikeRecords } from "../../../api/hikeRecordApi";
import { Icon } from "../../../components/common/Icon";
import { navigate, readHashParams } from "../../../hooks/useHashRoute";
import { formatDuration } from "../../../utils/hikeFormat";
import {
  activeAverage, averageLabel, chartBuckets, chartTitle, chartTop, formatHoursMinutes, groupByMonth, hasRecordsBefore, PERIOD_LABELS,
  periodTitle, periodTotals, recordsInPeriod, shiftedAnchor, type RecordPeriod, type RecordSummary,
} from "../../../utils/hikeRecordStats";
import { hikePaths } from "../../hikeRoutes";

const PERIODS: RecordPeriod[] = ["week", "month", "year", "all"];

/** 기록 상세에서 돌아오면 그때 보던 기간(`?period=`)으로 연다. 없으면 년. */
function initialPeriod(): RecordPeriod {
  const value = readHashParams().get("period");
  return PERIODS.find(period => period === value) ?? "year";
}

/** 기록 상세에서 돌아오면 그때 보던 지난 기간(`?offset=-1` 등)으로 연다. 미래는 없다. */
function initialOffset() {
  return Math.min(0, Math.trunc(Number(readHashParams().get("offset")) || 0));
}

const PREVIOUS_LABELS: Record<RecordPeriod, string> = { week: "전 주", month: "전 월", year: "전년도", all: "" };
const NEXT_LABELS: Record<RecordPeriod, string> = { week: "다음 주", month: "다음 월", year: "다음 해", all: "" };

/** 10월 11일 (토) */
function formatRecordDate(scheduleDate: string) {
  const [year, month, day] = scheduleDate.split("-").map(Number);
  const weekday = "일월화수목금토"[new Date(year, month - 1, day).getDay()];
  return `${month}월 ${day}일 (${weekday})`;
}

function recordMeta(record: RecordSummary) {
  const km = record.traveledDistanceMeters == null ? null : `${(record.traveledDistanceMeters / 1000).toFixed(1)} km`;
  const time = record.actualDurationSeconds == null ? null : formatDuration(Math.round(record.actualDurationSeconds / 60));
  return [km, time].filter(Boolean).join(" · ") || "기록 정보 없음";
}

type LoadState = { status: "loading" } | { status: "error" } | { status: "ready"; records: RecordSummary[] };

/** REC-04 내 등산 「기록」 탭: 기간별 합계 · 산행 거리 막대그래프 · 최근 등산 기록 */
export function RecordsView() {
  const [period, setPeriod] = useState<RecordPeriod>(initialPeriod);
  const [offset, setOffset] = useState(initialOffset);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [now] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    fetchCompletedHikeRecords()
      .then(records => { if (!cancelled) setState({ status: "ready", records }); })
      .catch(() => { if (!cancelled) setState({ status: "error" }); });
    return () => { cancelled = true; };
  }, [attempt]);

  const records = useMemo(() => state.status === "ready" ? state.records : [], [state]);
  // 지금 보고 있는 기간의 기준 날짜. offset -1이면 전 주 · 전 월 · 전년도.
  const anchor = useMemo(() => shiftedAnchor(period, now, offset), [period, now, offset]);
  const inPeriod = useMemo(() => recordsInPeriod(records, period, anchor), [records, period, anchor]);
  const totals = periodTotals(inPeriod);
  const time = formatHoursMinutes(totals.seconds);
  const months = useMemo(() => groupByMonth(inPeriod, now), [inPeriod, now]);
  const loading = state.status === "loading";
  const buckets = useMemo(() => chartBuckets(records, period, anchor), [records, period, anchor]);
  const canGoPrevious = period !== "all" && hasRecordsBefore(records, period, anchor);
  const canGoNext = period !== "all" && offset < 0;
  const maxKm = Math.max(0, ...buckets.map(bucket => bucket.km));
  const top = chartTop(maxKm);
  const peak = maxKm > 0 ? buckets.findIndex(bucket => bucket.km === maxKm) : -1;
  const average = activeAverage(buckets);

  return <section className="hike-records" aria-label="등산 기록">
    <div className="hike-records__periods" role="tablist" aria-label="기간">
      {PERIODS.map(item => <button key={item} type="button" role="tab" aria-selected={period === item}
        className={`hike-records__period${period === item ? " hike-records__period--on" : ""}`}
        onClick={() => { setPeriod(item); setOffset(0); }}>{PERIOD_LABELS[item]}</button>)}
    </div>

    {state.status === "error" ? <div className="hike-records__status" role="alert">
      <p>등산 기록을 불러오지 못했어요.</p>
      <button type="button" onClick={() => { setState({ status: "loading" }); setAttempt(value => value + 1); }}>다시 시도</button>
    </div> : <>
      <div className="hike-records__period-nav">
        {period !== "all" && <button type="button" className="hike-records__period-step" aria-label={PREVIOUS_LABELS[period]}
          disabled={!canGoPrevious} onClick={() => setOffset(value => value - 1)}><Icon name="Back" size={18} color="currentColor" /></button>}
        <p className="hike-records__period-title" aria-live="polite">{periodTitle(period, anchor)}</p>
        {period !== "all" && <button type="button" className="hike-records__period-step" aria-label={NEXT_LABELS[period]}
          disabled={!canGoNext} onClick={() => setOffset(value => Math.min(0, value + 1))}><Icon name="ChevronRight" size={18} color="currentColor" /></button>}
      </div>
      <div className="hike-records__total" aria-busy={state.status === "loading"}>
        <strong>{state.status === "loading" ? "–" : totals.km.toFixed(1)}</strong>
        <span>킬로미터</span>
      </div>
      {/* 요약 타일: 산행 · 총 시간 */}
      <dl className="hike-records__tiles">
        <div><dt>산행</dt><dd>{loading ? "–" : <>{totals.count}<small>번</small></>}</dd></div>
        <div><dt>총 시간</dt><dd>{loading ? "–" : <>{time.hours}<small>시간</small> {time.minutes}<small>분</small></>}</dd></div>
      </dl>

      <section className="hike-records__chart" aria-labelledby="hike-records-chart-title">
        <header>
          <h3 id="hike-records-chart-title">{chartTitle(period)}</h3>
          {average !== null && <p>{averageLabel(period, average)}</p>}
        </header>
        <div className="hike-records__plot">
          <ol className="hike-records__axis" aria-hidden="true">
            {[top, top / 2, 0].map(value => <li key={value}>{value}</li>)}
          </ol>
          <ol className="hike-records__bars">
            {/* 막대에 마우스를 올리거나 포커스하면 km가 뜬다. 최댓값 막대는 색만 진하게. */}
            {buckets.map((bucket, index) => <li key={bucket.label} className={index === peak ? "hike-records__bar--peak" : undefined}
              tabIndex={bucket.km > 0 ? 0 : undefined} aria-label={`${bucket.label} ${bucket.km} km`}>
              <span className="hike-records__bar-area">
                <span className="hike-records__bar" style={{ height: `${top ? bucket.km / top * 100 : 0}%` }}>
                  {bucket.km > 0 && <em aria-hidden="true">{bucket.km < 10 ? bucket.km.toFixed(1) : Math.round(bucket.km)} km</em>}
                </span>
              </span>
              <span className="hike-records__bar-label">{bucket.label}</span>
            </li>)}
          </ol>
        </div>
      </section>

      <section className="hike-records__recent" aria-labelledby="hike-records-recent-title">
        <h3 id="hike-records-recent-title">{offset === 0 ? "최근 등산 기록" : "등산 기록"}</h3>
        {state.status === "loading" ? <p className="hike-records__empty" role="status">등산 기록을 불러오는 중이에요.</p>
          : inPeriod.length === 0 ? <p className="hike-records__empty">이 기간에 마친 등산이 없어요.</p>
            : months.map(group => <section key={group.key} className="hike-records__month" aria-label={`${group.label} ${group.records.length}번 ${group.km.toFixed(1)} km`}>
              {/* 달별 타임라인: 달 제목과 합계, 그 아래 세로선에 점으로 이어진 기록 */}
              <header className="hike-records__month-head">
                <h4>{group.label}</h4>
                <span>{group.records.length}번 · {group.km.toFixed(1)} km</span>
              </header>
              <ul className="hike-records__timeline">
                {group.records.map(record => <li key={record.hikeRecordId}>
                  <button type="button" className="hike-records__card" onClick={() => navigate(hikePaths.record(record.scheduleDate, { period, offset }))}>
                    <span className="hike-records__card-copy">
                      <span className="hike-records__card-date">{formatRecordDate(record.scheduleDate)}</span>
                      <span className="hike-records__card-title">{record.mountainName} · {record.courseName}</span>
                      <span className="hike-records__card-meta">{recordMeta(record)}</span>
                    </span>
                    <Icon name="ChevronRight" size={20} color="currentColor" />
                  </button>
                </li>)}
              </ul>
            </section>)}
      </section>
    </>}
  </section>;
}
