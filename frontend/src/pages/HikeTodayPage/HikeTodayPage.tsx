import { useState } from "react";
import type { MapLibreMap } from "maplibre-gl";
import { toDateKey } from "../../api/hikeMock";
import { hikeStartErrorMessage, startOrResumeHikeRecord } from "../../api/hikeRecordApi";
import { Button } from "../../components/common/Button";
import { Toast } from "../../components/feedback";
import { HikeAlertConfirm, HikeFloatingControls, HikeRouteMap, LocationPermissionSheet, SpotFilterChips, SunArc, type SpotFilter } from "../../components/hike";
import { BottomNavigation, TopBar } from "../../components/layout";
import { MapAction, MapLayerAction, MapRecenterCompassAction } from "../../components/map";
import { navigate } from "../../hooks/useHashRoute";
import { checkLocation, useLocationPermission } from "../../hooks/useLocationPermission";
import { useToastMessage } from "../../hooks/useToastMessage";
import { useSunTimes } from "../../hooks/useSunTimes";
import { useHikeSchedules } from "../../store/hikeScheduleStore";
import { courseFixtures } from "../../api/courseMock";
import { startHikeSession, useHikeSession } from "../../store/hikeSessionStore";
import { useRestoreActiveHike } from "../../store/hikeSessionRestore";
import { hikePaths, navigateTab } from "../hikeRoutes";
import { useScheduleCourse } from "../../hooks/useScheduleCourse";
import { formatCourseDistance, hikeStartDistance, START_COURSE_METERS } from "../../utils/hikeTracking";
import "../hikePages.css";
import "./HikeTodayPage.css";

/** HIKE-03 오늘의 등산 (`#hikes/today`). 진입: FLOW-01 일정 알림 카드(진행 전) */
export function HikeTodayPage() {
  const [today] = useState(() => toDateKey(new Date()));
  const schedule = useHikeSchedules().find(item => item.date === today);
  const course = useScheduleCourse(schedule);
  const [filter, setFilter] = useState<SpotFilter>("all");
  const [dimension, setDimension] = useState<"2D" | "3D">("2D");
  const [recenterKey, setRecenterKey] = useState(0);
  const [currentPosition, setCurrentPosition] = useState<[number, number] | null>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [askingAlerts, setAskingAlerts] = useState(false);
  // 「시연 시작」으로 연 알림 확인이면 시연 모드로 시작한다.
  const [demo, setDemo] = useState(false);
  const location = useLocationPermission();
  const toast = useToastMessage();
  const session = useHikeSession();
  // 새로고침 후에도 진행 중인 등산이 있으면 시작 버튼이 그 등산으로 이어지게 한다.
  useRestoreActiveHike();
  const [starting, setStarting] = useState(false);
  const sunCoordinate = course?.route[Math.floor(course.route.length / 2)];
  const sun = useSunTimes(sunCoordinate);
  // 일정 API로 저장한 일정이면 등산 기록을 만든 뒤 넘어간다. 예시 일정은 화면 메모리로만 진행한다.
  const continueHike = async (alertsOn: boolean) => {
    if (!schedule || starting) return;
    // 예시 일정은 예시 코스의 산 ID가 있어야 한다. 일정 API 일정은 일정의 서버 산·코스 번호를 쓴다.
    const exampleMountainId = schedule.serverMountainId === undefined
      ? courseFixtures.find(item => item.id === schedule.courseId)?.mountainId : undefined;
    if (schedule.serverMountainId === undefined && !exampleMountainId) return;
    setAskingAlerts(false);
    let record;
    if (schedule.scheduleId !== undefined) {
      setStarting(true);
      try {
        record = await startOrResumeHikeRecord(schedule.scheduleId);
      } catch (error) {
        toast.show(hikeStartErrorMessage(error));
        return;
      } finally {
        setStarting(false);
      }
    }
    startHikeSession(schedule, exampleMountainId, alertsOn, record, demo);
    navigate(hikePaths.active(alertsOn));
  };

  const resumeHike = () => {
    if (!session || session.phase === "complete") return false;
    navigate(session.phase === "downhill" ? hikePaths.downhill(session.alertsOn) : hikePaths.active(session.alertsOn));
    return true;
  };

  // 위치를 받은 경우에만 알림 수신 여부(HIKE-04)를 묻고 등산 중으로 넘어간다.
  const startHike = async () => {
    if (resumeHike()) return;
    setDemo(false);
    const result = await location.check();
    if (result?.status === "granted") {
      // 코스 근처에 오기 전에는 시작하지 않는다. 개발 중에는 VITE_HIKE_START_ANYWHERE=true로 건너뛸 수 있다.
      const { longitude, latitude } = result.position.coords;
      const { allowed, distanceMeters } = hikeStartDistance(course?.route ?? [], [longitude, latitude]);
      const skipCheck = import.meta.env.DEV && import.meta.env.VITE_HIKE_START_ANYWHERE === "true";
      if (!allowed && distanceMeters !== null && !skipCheck) {
        toast.show(`코스에서 ${formatCourseDistance(distanceMeters)} 떨어져 있어요. 코스 ${START_COURSE_METERS}m 안에서 시작할 수 있어요.`);
        return;
      }
      setAskingAlerts(true);
    }
    else if (result?.status === "unavailable") toast.show("현재 위치를 받지 못했어요. 잠시 후 다시 시도해 주세요.");
  };

  // 시연: 위치·코스 거리 확인 없이 시작하고, 등산 중에는 코스를 따라 조금씩 전진한다.
  const startDemo = () => {
    if (resumeHike()) return;
    setDemo(true);
    setAskingAlerts(true);
  };
  const recenterToCurrentLocation = async () => {
    const result = await checkLocation();
    if (result.status !== "granted") {
      toast.show(result.status === "denied" || result.status === "blocked"
        ? "위치 권한을 허용하면 현재 위치로 이동할 수 있어요."
        : "현재 위치를 확인하지 못했어요. 다시 시도해 주세요.");
      return false;
    }
    setCurrentPosition([result.position.coords.longitude, result.position.coords.latitude]);
    setRecenterKey(key => key + 1);
    return true;
  };
  const hikeOngoing = session !== null && session.phase !== "complete";

  return <div className="hike-page hike-map-page hike-today-page">
    <main className="hike-page__body hike-map-page__body">
      {schedule && course ? <>
        <div className="hike-map-page__map">
          {course.route.length ? <HikeRouteMap route={course.route} mountainName={course.mountainName} spots={course.spots} filter={filter} dimension={dimension}
            position={currentPosition ?? undefined}
            onMapReady={setMap}
            recenterKey={recenterKey} padding={{ top: 150, bottom: 260, left: 38, right: 70 }}
            label={`${course.mountainName} ${course.courseName} 오늘 코스 지도`} />
            : <p className="hike-map-page__route-status" role="status">
              {course.routeLoading ? "코스 경로를 불러오는 중이에요." : "코스 경로를 불러오지 못했어요. 등산은 시작할 수 있어요."}</p>}
          <div className="hike-map-page__top">
            <TopBar title="오늘의 등산" showAction={false} onBack={() => navigate("")} />
            <SpotFilterChips value={filter} onChange={setFilter} />
          </div>
          <div className="hike-map-page__tools">
            <MapLayerAction map={map} />
            <MapAction iconName="3D" dimensionMode={dimension} onDimensionModeChange={setDimension}
              aria-label={dimension === "3D" ? "2D 지도로 전환" : "3D 지도로 전환"} />
            <MapRecenterCompassAction map={map} onRecenter={recenterToCurrentLocation} recenterLabel="현재 위치로 이동" />
          </div>
          <section className="hike-today-page__bottom" aria-label="오늘의 등산 정보와 시작">
            <button type="button" className="hike-today-page__route-chip" onClick={() => navigate(hikePaths.detail(schedule.date))}>
              <span>오늘 {schedule.startTime}</span>
              <strong>{schedule.mountainName} · {schedule.courseName}</strong>
              <span>{schedule.distanceKm.toFixed(1)}km · 일정 보기 ›</span>
            </button>
            <div className="hike-sun-controls">
              <SunArc sun={sun} />
              <HikeFloatingControls state="start" busy={location.checking || starting}
                mainLabel={location.checking ? "위치 확인 중" : starting ? "등산 시작 중" : "등산 시작"}
                onMain={() => void startHike()}
                secondaryLabel={hikeOngoing ? undefined : "시연 시작"} onSecondary={startDemo} />
            </div>
          </section>
        </div>
      </> : <div className="hike-page__empty-state">
        <TopBar title="오늘의 등산" showAction={false} onBack={() => navigate("")} />
        <p>오늘 등록된 등산 일정이 없어요.</p>
        <Button label="내 등산 캘린더로" onClick={() => navigate(hikePaths.calendar())} />
      </div>}
      {toast.message && <Toast className="hike-page__toast hike-today-page__toast" message={toast.message} />}
    </main>
    <BottomNavigation className="hike-page__nav" active="home" onNavigate={navigateTab} />

    {location.notice && <LocationPermissionSheet notice={location.notice} retrying={location.checking}
      onRetry={() => void startHike()} onDismiss={location.dismiss} />}
    {askingAlerts && <HikeAlertConfirm onAccept={() => void continueHike(true)}
      onDecline={() => void continueHike(false)} onDismiss={() => setAskingAlerts(false)} />}
  </div>;
}
