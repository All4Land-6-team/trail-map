import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../../components/common/Button";
import { Typography } from "../../../components/common/Typography";
import { BottomNavigation, TopBar, type BottomDestination } from "../../../components/layout";
import { formatAnalysisDistance, formatAnalysisDuration, steepRatioGrade,
  steepSlopeThreshold, type ComparisonCourseView } from "../../../utils/courseComparison";
import type { CourseComparisonState } from "../../../types/courseAnalysis";
import type { CourseGuideComparisonState } from "../../../types/courseGuide";
import { comparisonGuideView } from "../../../utils/courseGuideComparison";
import { formatProfileValue } from "../../../utils/courseDetailAnalysis";
import { ComparisonAnalysisStatus } from "./ComparisonAnalysisStatus";
import type { CartCourse } from "../types";
import { ScheduleRegistrationSheet } from "./ScheduleRegistrationSheet";
import type { PlanHike, PlannedHike } from "../../../types/hiking";

type ComparisonMetricsScreenProps = {
  courses: readonly CartCourse[];
  analysisCourses: readonly ComparisonCourseView[];
  analysisState: CourseComparisonState;
  guideState?: CourseGuideComparisonState;
  onRetryGuides?: () => void;
  onRetry: () => void;
  onBack: () => void;
  onCourseDetail: (courseId: string, scrollTop: number) => void;
  takeReturnScroll?: () => number | null;
  onKeepCart: () => void;
  onNavigate: (destination: BottomDestination) => void;
  plannedHikes: readonly PlannedHike[];
  onPlanHike: PlanHike;
};

type Metric = {
  id: 'distance' | 'gain' | 'duration' | 'steep';
  label: string;
  getValue: (course: ComparisonCourseView) => number | null;
  formatValue: (course: ComparisonCourseView) => string;
};

export function ComparisonMetricsScreen({
  courses,
  analysisCourses,
  analysisState,
  guideState = { status: 'unavailable', message: '공식 안내 시간 정보가 없어요.' },
  onRetryGuides,
  onRetry,
  onBack,
  onCourseDetail,
  takeReturnScroll,
  onKeepCart,
  onNavigate,
  plannedHikes,
  onPlanHike,
}: ComparisonMetricsScreenProps) {
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (analysisState.status === 'loading' || guideState.status === 'loading' || !scrollRef.current) return;
    const top = takeReturnScroll?.();
    if (top != null && scrollRef.current.scrollTop === 0) scrollRef.current.scrollTop = top;
  }, [analysisState.status, guideState.status, takeReturnScroll]);
  const schedulableCourses = courses.filter(course => course.scheduleAvailable !== false);
  const mountainName = analysisState.status === 'success' ? analysisState.data.mountainName : courses[0]?.mountain ?? '산';
  const steepThresholds = new Set(analysisCourses.filter(course => course.analysis?.metrics.steepSectionRatioPercent != null)
    .map(course => steepSlopeThreshold(course.analysis)));
  const differentSteepPolicies = steepThresholds.has(null) || steepThresholds.size > 1;
  const guideViews = new Map(analysisCourses.map(course => [course.id, comparisonGuideView(course, guideState)]));
  const guideFor = (course: ComparisonCourseView) => {
    const view = guideViews.get(course.id);
    return view?.status === 'available' ? view.guide : null;
  };
  const needsGuideRetry = guideState.status === 'error'
    || [...guideViews.values()].some(view => view?.status === 'error' || view?.status === 'outdated');
  const retryGuides = () => {
    if ([...guideViews.values()].some(view => view?.status === 'outdated')) onRetry();
    onRetryGuides?.();
  };
  const metrics: readonly Metric[] = [
    { id: 'distance', label: '거리 비교',
      getValue: course => course.analysis?.metrics.distanceMeters ?? null,
      formatValue: course => formatAnalysisDistance(course.analysis?.metrics.distanceMeters) },
    { id: 'gain', label: '누적 상승고도 비교',
      getValue: course => course.analysis?.metrics.elevationGainMeters ?? null,
      formatValue: course => formatProfileValue(course.analysis?.metrics.elevationGainMeters, 'm') },
    { id: 'duration', label: '공식 안내 시간 비교',
      getValue: course => guideFor(course)?.durationSeconds ?? null,
      formatValue: course => formatAnalysisDuration(guideFor(course)?.durationSeconds) },
    { id: 'steep', label: '급경사 비중 비교',
      getValue: course => course.analysis?.metrics.steepSectionRatioPercent ?? null,
      formatValue: course => differentSteepPolicies ? '—' : steepRatioGrade(course.analysis?.metrics.steepSectionRatioPercent) },
  ];

  return (
    <main className="cart-screen cart-metrics-screen">
      <TopBar
        title={`${mountainName} · 코스 비교표`}
        onBack={onBack}
        showAction={false}
        className="cart-metrics-topbar"
      />

      <div ref={scrollRef} className="cart-metrics-scroll" role="region" aria-label="코스 비교 내용" tabIndex={0}>
        <ul className="cart-metric-course-chips" aria-label="비교 코스">
          {analysisCourses.map((course, index) => (
            <li className="cart-metric-course-chip" key={course.id}>
              <span style={{ backgroundColor: course.color }} aria-hidden="true">{String.fromCharCode(65 + index)}</span>
              <Typography variant="controlLabel" title={course.name}>{course.shortName}</Typography>
            </li>
          ))}
        </ul>

        <Typography as="h2" variant="headingCard" className="cart-metrics-heading">코스별 비교</Typography>
        <div className="cart-metric-cards">
          {metrics.map((metric) => {
            const maxValue = Math.max(...analysisCourses.map((course) => metric.getValue(course) ?? 0), 1);
            return (
              <section className="cart-metric-card" key={metric.label} aria-label={metric.label}>
                <Typography as="h3" variant="buttonLabel">{metric.label}</Typography>
                <ul className="cart-metric-rows">
                  {analysisCourses.map((course, index) => {
                    const value = metric.getValue(course);
                    const guideView = guideViews.get(course.id);
                    const guide = guideView?.status === 'available' ? guideView.guide : null;
                    const guideMessage = guide?.routeLabel
                      ?? (guideView?.status === 'error' || guideView?.status === 'outdated' ? guideView.message : null);
                    return (
                      <li className="cart-metric-row" key={course.id}>
                        <span className="cart-metric-identity">
                          <Typography variant="controlLabel" className="cart-metric-key" style={{ backgroundColor: course.color }} aria-hidden="true">
                            {String.fromCharCode(65 + index)}
                          </Typography>
                          <Typography variant="bodyMedium" className="cart-metric-course-name" title={course.name}>{course.shortName}</Typography>
                        </span>
                        <Typography variant="buttonLabel" className={`cart-metric-value${metric.id === 'steep' ? ' cart-metric-grade' : ''}`}
                          data-steep-grade={metric.id === 'steep' ? metric.formatValue(course) : undefined}>
                          {metric.formatValue(course)}
                        </Typography>
                        {value != null && metric.id !== 'steep'
                          && <span className="cart-metric-track" aria-hidden="true">
                          <span style={{ width: `${(value / maxValue) * 100}%`, backgroundColor: course.color }} />
                        </span>}
                        {metric.id === 'duration' && guideMessage && <Typography as="p" variant="bodySmall" className="cart-metric-guide">
                          {guide ? <span className="cart-metric-guide-route">{guideMessage}</span> : guideMessage}
                        </Typography>}
                      </li>
                    );
                  })}
                </ul>
                {metric.id === 'duration' && <>
                  {guideState.status === 'loading' && <Typography as="p" variant="bodySmall" className="cart-metrics-note" role="status">
                    공식 안내 시간을 불러오는 중이에요.
                  </Typography>}
                  {guideState.status === 'error'
                    && <Typography as="p" variant="bodySmall" className="cart-metrics-note" role="status">{guideState.message}</Typography>}
                  {needsGuideRetry && onRetryGuides && <button type="button" className="cart-guide-retry" onClick={retryGuides}>공식 안내 다시 불러오기</button>}
                </>}
              </section>
            );
          })}
        </div>
        <ComparisonAnalysisStatus state={analysisState} courses={analysisCourses} onRetry={onRetry} showDetails={false} />
        <nav className="cart-course-detail-links" aria-label="선택한 코스 상세">
          {courses.map((course) => (
            <button type="button" key={course.id} onClick={() => onCourseDetail(course.id, scrollRef.current?.scrollTop ?? 0)}
              aria-label={`${course.name} 상세 보기`}>
              <Typography variant="bodyMedium">{course.shortName}</Typography>
              <Typography variant="controlLabel">상세 보기 <span aria-hidden="true">›</span></Typography>
            </button>
          ))}
        </nav>
      </div>

      <section className="cart-metrics-actions" aria-label="코스 비교 작업">
        <div>
          <Button variant="secondary" fullWidth onClick={onKeepCart}>담기 유지</Button>
          <Button fullWidth disabled={!schedulableCourses.length} onClick={() => setScheduleOpen(true)}>
            {schedulableCourses.length ? "일정 등록" : "일정 연동 예정"}
          </Button>
        </div>
      </section>
      <BottomNavigation active="saved" onNavigate={onNavigate} className="cart-bottom-nav" />

      {scheduleOpen && schedulableCourses.length > 0 && (
        <ScheduleRegistrationSheet
          courses={schedulableCourses}
          courseSummaries={Object.fromEntries(analysisCourses.map(course => [course.id,
            `${formatAnalysisDistance(course.analysis?.metrics.distanceMeters)} · 공식 안내 ${formatAnalysisDuration(guideFor(course)?.durationSeconds)}`]))}
          selectCourseFirst
          existingSchedules={plannedHikes}
          onClose={() => setScheduleOpen(false)}
          onConfirm={async (courseId, schedule, options) => {
            const course = schedulableCourses.find((item) => item.id === courseId);
            if (!course) throw new Error("선택한 코스를 다시 확인해 주세요.");
            await onPlanHike({
              ...schedule,
              courseId,
              mountain: course.mountain,
              courseName: course.name,
              distanceKm: course.distanceKm,
            }, options);
          }}
        />
      )}
    </main>
  );
}
