import { Checkbox } from "../../../components/common/Checkbox";
import { CourseProfileChart } from "../../../components/chart/CourseProfileChart";
import { ReviewCarousel } from "../../../components/review/ReviewCarousel";
import { EmptyState } from "../../../components/feedback";
import type { CourseDetailData, ProfileVisibility } from "../../../types/courseDetail";
import type { CourseAnalysisState } from "../../../types/courseAnalysis";
import type { CommunityReview } from "../../../types/community";
import { PROFILE_SLOPE_WINDOW_METERS, formatProfileValue, profileSlopeDirection,
  type courseProfilePlot, type detailAnalysisView, type ProfileSelection } from "../../../utils/courseDetailAnalysis";
import { CourseAnalysisStatus } from "./CourseAnalysisStatus";
import { CourseBasicInfo } from "./CourseBasicInfo";
import { steepRatioGrade } from "../../../utils/courseComparison";

type Props = {
  data: CourseDetailData;
  analysisState: CourseAnalysisState;
  analysisView: ReturnType<typeof detailAnalysisView>;
  onRetryAnalysis: () => void;
  reviews: readonly CommunityReview[];
  reviewTotal: number;
  visibility: ProfileVisibility;
  plot: ReturnType<typeof courseProfilePlot>;
  selection: ProfileSelection | null;
  mapLinked: boolean;
  onSelect: (index: number) => void;
  onToggle: (key: keyof ProfileVisibility) => void;
  onReviewsOpen?: () => void;
};
export function CourseAnalysis({ data, analysisState, analysisView, onRetryAnalysis, reviews, reviewTotal,
  visibility, plot, selection, mapLinked, onSelect, onToggle, onReviewsOpen }: Props) {
  const { course } = data;
  const { analysis, samples, development } = analysisView;
  const metrics = analysis?.metrics;
  const sample = selection?.sample;
  const active = selection?.activeSteepSection;
  return <div className="course-analysis" role="tabpanel" id="course-analysis-panel" aria-label="코스 상세">
    <header className="course-analysis__intro">
      <h1>{course.name}</h1>
      <p>{!course.routeSource && <>{formatProfileValue(metrics?.distanceMeters == null ? null : metrics.distanceMeters / 1000, "km", 2)}{" · "}</>}
        {"상승 "}{formatProfileValue(metrics?.elevationGainMeters, "m")}
        {" · 급경사 비중 "}{steepRatioGrade(metrics?.steepSectionRatioPercent)}</p>
    </header>
    {course.routeSource && <CourseBasicInfo course={course} />}
    <CourseAnalysisStatus state={analysisState} development={development} onRetry={onRetryAnalysis} />
    <section className="course-analysis__profile" aria-label="코스 프로필">
      <div className="course-analysis__heading"><h2>코스 프로필</h2><span>최고 {formatProfileValue(metrics?.maxElevationMeters, "m")}</span></div>
      {selection && sample ? <>
        <div className="course-profile-options">
          <Checkbox label="고도" showLabel checked={visibility.elevation} containerClassName="course-profile-options__elevation" onChange={() => onToggle("elevation")} />
          <Checkbox label="경사도" showLabel checked={visibility.slope} containerClassName="course-profile-options__slope" onChange={() => onToggle("slope")} />
        </div>
        <dl className="course-profile-readout" aria-label="그래프 선택 위치 값">
          <div><dt>거리</dt><dd>{formatProfileValue(sample.distanceKm, "km", 2)}</dd></div>
          {visibility.elevation && <div><dt>고도</dt><dd>{formatProfileValue(sample.elevationMeters, "m")}</dd></div>}
          {visibility.slope && <div className="course-profile-readout__slope"><dt>평균 경사 ({PROFILE_SLOPE_WINDOW_METERS}m)</dt>
            <dd>{formatProfileValue(selection.slopeSection?.slopePercent, "%")}</dd></div>}
        </dl>
        <CourseProfileChart samples={samples} selection={selection} plot={plot} visibility={visibility} onSelect={onSelect} />
        {active && <p className="course-profile-selection" aria-live="polite">
          {active.startKm.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}–{formatProfileValue(active.endKm, 'km', 2)}
          {' · '}{profileSlopeDirection(active.slopePercent)} {formatProfileValue(Math.abs(active.slopePercent), '%')}
        </p>}
        {!mapLinked && <p className="course-analysis-status">이 분석의 위치는 현재 지도 경로에 표시하지 않아요.</p>}
        {!samples.some(point => point.elevationMeters !== null) && !plot.slopeSections.length
          && <p className="course-analysis-status">유효한 고도·경사 값이 없어 그래프 선을 표시하지 않아요.</p>}
      </> : <EmptyState title="표시할 분석 프로필이 없어요." description="분석 조회 상태를 확인해 주세요." showIcon={false} className="course-detail-empty" />}
    </section>
    <section className="course-analysis__reviews" aria-label="코스 후기">
      <div className="course-analysis__heading"><h2>코스 후기</h2><span>후기 {reviewTotal}</span></div>
      <ReviewCarousel type="course" reviews={reviews} onReviewClick={() => onReviewsOpen?.()} onViewAll={() => onReviewsOpen?.()} />
    </section>
  </div>;
}
