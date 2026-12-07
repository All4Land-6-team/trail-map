import { CourseProfileChart } from "../../../components/chart/CourseProfileChart";
import { ReviewCarousel } from "../../../components/review/ReviewCarousel";
import { EmptyState } from "../../../components/feedback";
import type { CourseDetailData } from "../../../types/courseDetail";
import type { CourseAnalysisState } from "../../../types/courseAnalysis";
import type { CommunityReview } from "../../../types/community";
import { PROFILE_SLOPE_COLORS, PROFILE_SLOPE_LEVEL_LABELS, formatProfileValue, profileSlopeDirection, profileSlopeLevel,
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
  plot: ReturnType<typeof courseProfilePlot>;
  selection: ProfileSelection | null;
  mapLinked: boolean;
  onSelect: (index: number) => void;
  onReviewsOpen?: () => void;
};
export function CourseAnalysis({ data, analysisState, analysisView, onRetryAnalysis, reviews, reviewTotal,
  plot, selection, mapLinked, onSelect, onReviewsOpen }: Props) {
  const { course } = data;
  const { analysis, samples, development } = analysisView;
  const metrics = analysis?.metrics;
  const sample = selection?.sample;
  const active = selection?.activeSteepSection;
  const slope = selection?.slopeSection?.slopePercent ?? null;
  const slopeLevel = slope === null ? null : profileSlopeLevel(slope);
  return <div className="course-analysis" role="tabpanel" id="course-analysis-panel" aria-label="코스 상세">
    <header className="course-analysis__intro">
      <h1>{course.name}</h1>
      <p className="course-analysis__tags">
        {!course.routeSource && <span>{formatProfileValue(metrics?.distanceMeters == null ? null : metrics.distanceMeters / 1000, "km", 2)}</span>}
        <span>상승 {formatProfileValue(metrics?.elevationGainMeters, "m", 0)}</span>
        <span className="course-analysis__tag--steep">급경사 비중 {steepRatioGrade(metrics?.steepSectionRatioPercent)}</span>
      </p>
    </header>
    {course.routeSource && <CourseBasicInfo course={course} />}
    <CourseAnalysisStatus state={analysisState} development={development} onRetry={onRetryAnalysis} />
    <section className="course-analysis__profile" aria-label="코스 프로필">
      <div className="course-analysis__heading"><h2>코스 프로필</h2><span>최고 {formatProfileValue(metrics?.maxElevationMeters, "m", 0)}</span></div>
      {selection && sample ? <>
        <dl className="course-profile-readout" aria-label="그래프 선택 위치 값">
          <div><dt>고도</dt><dd>{sample.elevationMeters === null ? "—" : <>{formatProfileValue(sample.elevationMeters, "", 0).trim()}<small>m</small></>}</dd></div>
          <div className="course-profile-readout__slope" data-slope-level={slopeLevel ?? undefined}
            style={slopeLevel ? { ["--slope-color" as string]: PROFILE_SLOPE_COLORS[slopeLevel] } : undefined}>
            <dt>경사</dt>
            <dd>{slope === null ? "—" : <>{slope > 0 ? "+" : ""}{formatProfileValue(slope, "%")}</>}
              {slopeLevel && <span className="course-profile-readout__badge">{PROFILE_SLOPE_LEVEL_LABELS[slopeLevel]}</span>}</dd>
          </div>
        </dl>
        <CourseProfileChart samples={samples} selection={selection} plot={plot} onSelect={onSelect} />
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
