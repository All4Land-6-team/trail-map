import { useEffect, useMemo, useState } from "react";
import { fetchCompletedHikeRecords } from "../../../api/hikeRecordApi";
import { Icon } from "../../../components/common/Icon";
import { navigate, readHashParams } from "../../../hooks/useHashRoute";
import { formatDuration } from "../../../utils/hikeFormat";
import {
  activeAverage, averageLabel, chartBuckets, chartTitle, chartTop, formatTotalTime, PERIOD_LABELS, periodTitle, periodTotals,
  recordsInPeriod, type RecordPeriod, type RecordSummary,
} from "../../../utils/hikeRecordStats";
import { hikePaths } from "../../hikeRoutes";

const PERIODS: RecordPeriod[] = ["week", "month", "year", "all"];

/** 기록 상세에서 돌아오면 그때 보던 기간(`?period=`)으로 연다. 없으면 년. */
function initialPeriod(): RecordPeriod {
  const value = readHashParams().get("period");
  return PERIODS.find(period => period === value) ?? "year";
}

/** 10월 11일 */
function formatRecordDate(scheduleDate: string) {
  const [, month, day] = scheduleDate.split("-").map(Number);
  return `${month}월 ${day}일`;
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
  const inPeriod = useMemo(() => recordsInPeriod(records, period, now), [records, period, now]);
  const totals = periodTotals(inPeriod);
  const buckets = useMemo(() => chartBuckets(records, period, now), [records, period, now]);
  const maxKm = Math.max(0, ...buckets.map(bucket => bucket.km));
  const top = chartTop(maxKm);
  const peak = maxKm > 0 ? buckets.findIndex(bucket => bucket.km === maxKm) : -1;
  const average = activeAverage(buckets);

  return <section className="hike-records" aria-label="등산 기록">
    <div className="hike-records__periods" role="tablist" aria-label="기간">
      {PERIODS.map(item => <button key={item} type="button" role="tab" aria-selected={period === item}
        className={`hike-records__period${period === item ? " hike-records__period--on" : ""}`}
        onClick={() => setPeriod(item)}>{PERIOD_LABELS[item]}</button>)}
    </div>

    {state.status === "error" ? <div className="hike-records__status" role="alert">
      <p>등산 기록을 불러오지 못했어요.</p>
      <button type="button" onClick={() => { setState({ status: "loading" }); setAttempt(value => value + 1); }}>다시 시도</button>
    </div> : <>
      <p className="hike-records__period-title">{periodTitle(period, now)}</p>
      <div className="hike-records__total" aria-busy={state.status === "loading"}>
        <strong>{state.status === "loading" ? "–" : totals.km.toFixed(1)}</strong>
        <span>킬로미터</span>
      </div>
      <dl className="hike-records__stats">
        <div><dt>산행</dt><dd>{state.status === "loading" ? "–" : totals.count}</dd></div>
        <div><dt>시간</dt><dd>{state.status === "loading" ? "–" : formatTotalTime(totals.seconds)}</dd></div>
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
        <h3 id="hike-records-recent-title">최근 등산 기록</h3>
        {state.status === "loading" ? <p className="hike-records__empty" role="status">등산 기록을 불러오는 중이에요.</p>
          : inPeriod.length === 0 ? <p className="hike-records__empty">이 기간에 마친 등산이 없어요.</p>
            : <ul>
              {inPeriod.map(record => <li key={record.hikeRecordId}>
                <button type="button" className="hike-records__card" onClick={() => navigate(hikePaths.record(record.scheduleDate, { period }))}>
                  <span className="hike-records__card-copy">
                    <span className="hike-records__card-date">{formatRecordDate(record.scheduleDate)}</span>
                    <span className="hike-records__card-title">{record.mountainName} · {record.courseName}</span>
                    <span className="hike-records__card-meta">{recordMeta(record)}</span>
                  </span>
                  <Icon name="ChevronRight" size={20} color="currentColor" />
                </button>
              </li>)}
            </ul>}
      </section>
    </>}
  </section>;
}
