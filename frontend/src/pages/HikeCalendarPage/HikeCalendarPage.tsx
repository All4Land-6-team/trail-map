import { useEffect, useState } from "react";
import { fetchCompletedHikeRecords } from "../../api/hikeRecordApi";
import { toDateKey } from "../../api/hikeMock";
import { Button } from "../../components/common/Button";
import { Calendar } from "../../components/hike";
import { BottomNavigation, TopBar } from "../../components/layout";
import { navigate, readHashParams } from "../../hooks/useHashRoute";
import { loadSchedulesForMonth, useHikeSchedules, useScheduleSavedAt } from "../../store/hikeScheduleStore";
import { useHikeSession } from "../../store/hikeSessionStore";
import { useFinishPastHikeDay } from "../../store/hikeDayEnd";
import { useScheduleDateStatus, useScheduleRecord } from "../../store/scheduleRecord";
import { hikePaths, leaveMyHikes, navigateTab } from "../hikeRoutes";
import { formatDateTitle, parseDateKey } from "../../utils/hikeFormat";
import { NicknameCard } from "./components/NicknameCard";
import { PlanCard } from "./components/PlanCard";
import { RecordsView } from "./components/RecordsView";
import { CompletedRecordCard, InProgressRecordCard } from "./components/RecordCard";
import "../hikePages.css";
import "./HikeCalendarPage.css";

/** 오프라인으로 보여 주는 일정을 받은 시각 (예: 11월 19일 오전 7:05) */
function formatSavedAt(savedAt: string) {
  return new Date(savedAt).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** `?date=YYYY-MM-DD`로 들어오면 그 날짜를, 아니면 오늘을 선택한다. */
function initialDate() {
  const value = readHashParams().get("date");
  const date = value ? parseDateKey(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

type MyHikesView = "calendar" | "records";

/** 캘린더 칸 색칠에 쓰는 날짜별 걸은 거리(km). 하루에 두 번 걸었으면 합친다. 못 받으면 빈 값(완료한 날은 가장 연한 색). */
function useCompletedDistances(refreshKey: unknown) {
  const [distances, setDistances] = useState<Record<string, number>>({});
  useEffect(() => {
    let cancelled = false;
    fetchCompletedHikeRecords().then(records => {
      if (cancelled) return;
      const next: Record<string, number> = {};
      for (const record of records) next[record.scheduleDate] = (next[record.scheduleDate] ?? 0) + (record.traveledDistanceMeters ?? 0) / 1000;
      setDistances(next);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [refreshKey]);
  return distances;
}

/** HIKE-01 내 등산 캘린더 (`#hikes/calendar`). 「기록」 탭(`?view=records`)은 REC-04 기간별 등산 기록. 지난 날짜를 고르면 REC-01 완료한 등산 · REC-02 진행중 등산 카드를 보여 준다. */
export function HikeCalendarPage() {
  const schedules = useHikeSchedules();
  const savedAt = useScheduleSavedAt();
  const [selected, setSelected] = useState(initialDate);
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));
  // 처음 불러온 기간(지난 6개월) 밖의 달로 넘기면 그 달 일정과 기록 요약을 불러와 완료한 날을 칠한다.
  useEffect(() => { loadSchedulesForMonth(month).catch(() => undefined); }, [month]);

  const selectedKey = toDateKey(selected);
  const schedule = schedules.find(item => item.date === selectedKey);
  const record = useScheduleRecord(schedule);
  const dateStatus = useScheduleDateStatus(schedules);
  const distances = useCompletedDistances(dateStatus.completed.length);
  const session = useHikeSession();
  const [view, setView] = useState<MyHikesView>(() => readHashParams().get("view") === "records" ? "records" : "calendar");
  // 일정 날 24시가 지난 진행 중 등산은 완료로 바꿔 보여 준다.
  useFinishPastHikeDay();

  return <div className="hike-page hike-calendar-page">
    <TopBar title="내 등산" showAction={false} onBack={leaveMyHikes} />
    <main className="hike-page__body hike-calendar-page__body">
      <div className="hike-calendar-page__tabs" role="tablist" aria-label="내 등산 보기">
        {([["calendar", "캘린더"], ["records", "기록"]] as const).map(([key, label]) =>
          <button key={key} type="button" role="tab" aria-selected={view === key}
            className={`hike-calendar-page__tab${view === key ? " hike-calendar-page__tab--on" : ""}`}
            onClick={() => setView(key)}>{label}</button>)}
      </div>
      {view === "records" ? <RecordsView /> : <>
      <NicknameCard />
      {savedAt && <p className="hike-calendar-page__offline" role="status">
        통신이 끊겨 {formatSavedAt(savedAt)}에 받은 일정을 보여 드려요. 일정 등록·수정은 연결된 뒤에 할 수 있어요.
      </p>}
      <Calendar className="hike-calendar-page__calendar" month={month} selectedDate={selected}
        scheduledDates={schedules.map(item => item.date)} completedDates={dateStatus.completed}
        inProgressDates={dateStatus.inProgress} distanceByDate={distances} onMonthChange={setMonth} onDateSelect={setSelected} />
      <section className="hike-calendar-page__day" aria-live="polite">
        <h2 className="hike-calendar-page__date">{formatDateTitle(selected)}</h2>
        {schedule && record?.status === "COMPLETED" ? <>
          <CompletedRecordCard schedule={schedule} record={record} />
          <Button fullWidth className="hike-calendar-page__record-button" label="등산 기록 보기"
            onClick={() => navigate(hikePaths.record(schedule.date))} />
        </> : schedule && record ? <>
          <InProgressRecordCard schedule={schedule} record={record} />
          {/* 마지막 진행 상태 화면으로 돌아간다: 등산 중 → HIKE-05, 하산 중 → HIKE-07 */}
          <Button fullWidth className="hike-calendar-page__record-button"
            label={record.status === "DESCENDING" ? "하산중 화면 보기" : "등산중 화면 보기"}
            onClick={() => navigate(record.status === "DESCENDING" ? hikePaths.downhill(session?.alertsOn ?? false)
              : hikePaths.active(session?.alertsOn ?? false))} />
        </>
        : schedule
          // 날짜가 지났는데 등산하지 않은 일정은 일정 상세로 들어가지 않는다.
          ? <PlanCard schedule={schedule}
            onOpen={selectedKey < toDateKey(new Date()) ? undefined : () => navigate(hikePaths.detail(schedule.date))} />
          : <p className="hike-calendar-page__empty">선택한 날짜에 등록된 등산 일정이 없어요.</p>}
      </section>
      </>}
    </main>
    <BottomNavigation className="hike-page__nav" active="myHikes" onNavigate={navigateTab} />
  </div>;
}
