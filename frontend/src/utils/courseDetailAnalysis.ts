import type { Course } from '../types/course.ts';
import type { CourseAnalysis, CourseAnalysisState } from '../types/courseAnalysis.ts';
import type { CourseProfileSample } from '../types/courseDetail.ts';
import { nearestProfileIndex } from './courseProfile.ts';

/** 실제 경로 API의 선은 분석과 독립적으로 유지한다. 예시 좌표로 보충하지 않는다. */
export function detailAnalysisView(course: Course | null, state: CourseAnalysisState) {
  const loaded = state.status === 'success' ? state.data : null;
  const samples: CourseProfileSample[] = loaded?.profile?.samples.map(point => ({
    distanceKm: point.distanceMeters / 1000, elevationMeters: point.elevationMeters,
    slopePercent: point.slopePercent, coordinate: point.coordinate,
  })) ?? [];
  return {
    analysis: loaded?.analysis ?? null, samples,
    routeCoordinates: course?.routeSource ? course.routeCoordinates : samples.map(point => point.coordinate),
    development: course?.analysisReference?.development === true || loaded?.analysis.sourceKind === 'development',
  };
}

export function formatProfileValue(value: number | null | undefined, unit: string, digits = 1) {
  return value == null || !Number.isFinite(value) ? '—'
    : value.toLocaleString('ko-KR', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + (unit === '%' ? '' : ' ') + unit;
}

export function detailRouteLabel(course: Course, state: CourseAnalysisState, view: ReturnType<typeof detailAnalysisView>) {
  if (course.routeSource) return null;
  if (state.status === 'loading') return '분석 경로 조회 중';
  if (!view.samples.length) return '분석 경로 없음';
  return view.development ? '개발용 예시 경로' : null;
}

/** 100,000개 샘플도 spread 없이 처리하며, 결측값은 축 계산에서만 제외한다. */
export function courseProfileAxes(samples: readonly CourseProfileSample[], slopeValues?: readonly (number | null)[]) {
  let distanceMax = 0, elevationMin = Infinity, elevationMax = -Infinity, slopeMin = Infinity, slopeMax = -Infinity;
  for (const point of samples) {
    distanceMax = Math.max(distanceMax, point.distanceKm);
    if (point.elevationMeters !== null && Number.isFinite(point.elevationMeters)) {
      elevationMin = Math.min(elevationMin, point.elevationMeters);
      elevationMax = Math.max(elevationMax, point.elevationMeters);
    }
    if (!slopeValues && point.slopePercent !== null && Number.isFinite(point.slopePercent)) {
      slopeMin = Math.min(slopeMin, point.slopePercent);
      slopeMax = Math.max(slopeMax, point.slopePercent);
    }
  }
  if (slopeValues) for (const value of slopeValues) {
    if (value !== null && Number.isFinite(value)) {
      slopeMin = Math.min(slopeMin, value);
      slopeMax = Math.max(slopeMax, value);
    }
  }
  const elevationPadding = Math.max(5, (elevationMax - elevationMin) * 0.08);
  const slopePadding = Math.max(1, (slopeMax - slopeMin) * 0.08);
  return {
    distanceMax: Math.max(0.1, distanceMax),
    elevationMin: elevationMin === Infinity ? 0 : Math.floor((elevationMin - elevationPadding) / 10) * 10,
    elevationMax: elevationMax === -Infinity ? 100 : Math.ceil((elevationMax + elevationPadding) / 10) * 10,
    slopeMin: slopeMin === Infinity || slopeMin >= 0 ? 0 : Math.floor((slopeMin - slopePadding) / 5) * 5,
    slopeMax: slopeMax === -Infinity ? 20 : slopeMax <= 0 ? (slopeMin < 0 ? 0 : 5) : Math.ceil((slopeMax + slopePadding) / 5) * 5,
  };
}

export type SlopeSection = { startKm: number; endKm: number; slopePercent: number };
export type SteepProfilePath = { id: number; coordinates: CourseProfileSample['coordinate'][]; section: SlopeSection };
export type ProfileSelection = {
  index: number;
  sample: CourseProfileSample;
  slopeSection: SlopeSection | null;
  activeSteepSection: SlopeSection | null;
};
export const PROFILE_SLOPE_WINDOW_METERS = 100;

/** 화면에 그리는 경사 요약에서 기준을 충족한 최대 세 구간. 동률은 출발점에 가까운 순서다. */
export function topSteepProfileSections(sections: readonly SlopeSection[], threshold: number | null): SlopeSection[] {
  if (threshold === null || !Number.isFinite(threshold) || threshold <= 0) return [];
  return sections.filter(section => Number.isFinite(section.startKm) && Number.isFinite(section.endKm)
    && section.startKm >= 0 && section.endKm > section.startKm
    && Number.isFinite(section.slopePercent) && Math.abs(section.slopePercent) >= threshold)
    .sort((a, b) => Math.abs(b.slopePercent) - Math.abs(a.slopePercent) || a.startKm - b.startKm)
    .slice(0, 3);
}

/** 표시 전용 구간 요약. 원본의 부호 있는 경사를 거리로 가중하며 결측 전후는 합치지 않는다. */
export function summarizeProfileSlope(samples: readonly CourseProfileSample[], intervalMeters = 50): SlopeSection[] {
  if (!Number.isFinite(intervalMeters) || intervalMeters <= 0) throw new RangeError('구간 길이는 양수여야 합니다.');
  const sections: SlopeSection[] = [];
  let start = 0, end = 0, weighted = 0, length = 0;
  const flush = () => {
    if (length > 0) sections.push({ startKm: start / 1000, endKm: end / 1000, slopePercent: weighted / length });
    weighted = 0; length = 0;
  };
  for (let i = 1; i < samples.length; i++) {
    const before = samples[i - 1], after = samples[i];
    let from = before.distanceKm * 1000;
    const to = after.distanceKm * 1000, slope = after.slopePercent;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from
      || slope === null || !Number.isFinite(slope)
      || before.elevationMeters === null || after.elevationMeters === null
      || !Number.isFinite(before.elevationMeters) || !Number.isFinite(after.elevationMeters)) {
      flush(); continue;
    }
    while (from < to) {
      // 정수 경계의 부동소수점 오차로 길이 0인 구간을 반복 생성하지 않는다.
      const boundary = (Math.floor((from + 1e-7) / intervalMeters) + 1) * intervalMeters;
      const until = Math.min(to, boundary);
      if (length === 0) start = from;
      weighted += slope * (until - from);
      length += until - from;
      end = until;
      from = until;
      if (boundary - until < 1e-7) flush();
    }
  }
  flush();
  return sections;
}

/** 인접 경계에서는 시작하는 구간을 선택하되 마지막 끝점과 결측 직전 유효 끝점도 포함한다. */
export function profileSlopeSectionAt(sections: readonly SlopeSection[], distanceKm: number): SlopeSection | null {
  if (!Number.isFinite(distanceKm)) return null;
  let low = 0, high = sections.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sections[middle].startKm <= distanceKm) low = middle + 1;
    else high = middle;
  }
  const section = sections[low - 1];
  return section && distanceKm <= section.endKm ? section : null;
}

export function courseProfilePlot(samples: readonly CourseProfileSample[], threshold: number | null) {
  const slopeSections = summarizeProfileSlope(samples, PROFILE_SLOPE_WINDOW_METERS);
  const steepThreshold = threshold !== null && Number.isFinite(threshold) && threshold > 0 ? threshold : null;
  const steepBoundaries = steepThreshold === null ? [] : [steepThreshold, -steepThreshold].filter(boundary =>
    slopeSections.some(({ slopePercent }) => boundary > 0 ? slopePercent >= boundary : slopePercent <= boundary));
  return { slopeSections, highlightedSections: topSteepProfileSections(slopeSections, steepThreshold), steepBoundaries,
    colorRuns: profileColorRuns(slopeSections) };
}

export type ProfileSlopeLevel = 'easy' | 'mid' | 'hard' | 'steep';
export const PROFILE_SLOPE_LEVELS: readonly ProfileSlopeLevel[] = ['easy', 'mid', 'hard', 'steep'];
export const PROFILE_SLOPE_LEVEL_LABELS: Record<ProfileSlopeLevel, string> = { easy: '완만', mid: '보통', hard: '가파름', steep: '급경사' };
/** 숲길 색 조합. 프로필 그래프와 상세 지도 코스선이 같은 색을 쓴다. */
export const PROFILE_SLOPE_COLORS: Record<ProfileSlopeLevel, string> = {
  easy: '#2e9e6a', mid: '#e0a526', hard: '#e0702a', steep: '#c8382b',
};

/** 색 단계는 분석의 급경사 기준과 별개로 10%마다 고정한다. 내리막은 완만에 포함하고, 한국 등산로는 20%대가 흔해 빨강은 30% 이상에만 쓴다. */
export function profileSlopeLevel(slopePercent: number): ProfileSlopeLevel {
  if (slopePercent < 10) return 'easy';
  if (slopePercent < 20) return 'mid';
  return slopePercent < 30 ? 'hard' : 'steep';
}

export type ProfileColorRun = { startKm: number; endKm: number; level: ProfileSlopeLevel };
/** 색이 100m마다 바뀌지 않도록 이어진 이웃 구간과 1:2:1로 평균한 경사로 단계를 정하고, 같은 단계는 하나로 묶는다. */
export function profileColorRuns(sections: readonly SlopeSection[]): ProfileColorRun[] {
  const touches = (a: SlopeSection | undefined, b: SlopeSection | undefined) => !!a && !!b && Math.abs(a.endKm - b.startKm) < 1e-9;
  const runs: ProfileColorRun[] = [];
  sections.forEach((section, i) => {
    const before = touches(sections[i - 1], section) ? sections[i - 1] : section;
    const after = touches(section, sections[i + 1]) ? sections[i + 1] : section;
    const level = profileSlopeLevel((before.slopePercent + 2 * section.slopePercent + after.slopePercent) / 4);
    const last = runs.at(-1);
    if (last && last.level === level && Math.abs(last.endKm - section.startKm) < 1e-9) last.endKm = section.endKm;
    else runs.push({ startKm: section.startKm, endKm: section.endKm, level });
  });
  return runs;
}

/** 지도에서 누른 구간의 중앙이나 구간 경계를 원본 프로필의 인접 좌표 사이에서 찾는다. */
export function profileSampleAtDistance(samples: readonly CourseProfileSample[], km: number): CourseProfileSample | null {
  if (!Number.isFinite(km)) return null;
  const index = nearestProfileIndex(samples, km);
  const nearest = samples[index];
  if (!nearest) return null;
  if (nearest.distanceKm === km) return nearest;
  const endIndex = index + (nearest.distanceKm < km ? 1 : 0);
  const before = samples[endIndex - 1], after = samples[endIndex];
  if (!before || !after || after.distanceKm <= before.distanceKm) return null;
  const t = (km - before.distanceKm) / (after.distanceKm - before.distanceKm);
  return {
    distanceKm: km,
    coordinate: [before.coordinate[0] + t * (after.coordinate[0] - before.coordinate[0]),
      before.coordinate[1] + t * (after.coordinate[1] - before.coordinate[1])],
    elevationMeters: before.elevationMeters === null || after.elevationMeters === null ? null
      : before.elevationMeters + t * (after.elevationMeters - before.elevationMeters),
    slopePercent: after.slopePercent,
  };
}

export function selectCourseProfile(samples: readonly CourseProfileSample[], index: number,
  plot: ReturnType<typeof courseProfilePlot>, selected: boolean, km?: number): ProfileSelection | null {
  const sample = (km === undefined ? null : profileSampleAtDistance(samples, km)) ?? samples[index];
  if (!sample) return null;
  const slopeSection = sample.elevationMeters === null ? null : profileSlopeSectionAt(plot.slopeSections, sample.distanceKm);
  const activeSteepSection = selected && slopeSection && plot.highlightedSections.includes(slopeSection) ? slopeSection : null;
  return { index, sample, slopeSection, activeSteepSection };
}

/** 경로와 분석을 각각 가져오므로 둘 다 같은 실제 코스의 현재 버전인지 확인한다. */
export function profileMatchesCourseRoute(course: Course | null, analysis: CourseAnalysis | null) {
  return !!course?.routeSource && !!analysis && analysis.analysisId !== null
    && analysis.sourceKind !== 'development'
    && (analysis.qualityStatus === 'AVAILABLE' || analysis.qualityStatus === 'PARTIAL')
    && course.backendCourseId === analysis.courseId && course.analysisReference?.mountainId === analysis.mountainId
    && course.courseVersion === analysis.currentCourseVersion && analysis.currentCourseVersion === analysis.analyzedCourseVersion;
}

/** 그래프에 쓰는 거리 경계로 LineString을 자르고 그 사이 원본 굴곡 좌표는 그대로 넣는다. */
export function steepProfilePaths(samples: readonly CourseProfileSample[], sections: readonly SlopeSection[]): SteepProfilePath[] {
  return sections.flatMap((section, id) => {
    const coordinates = profilePathBetween(samples, section.startKm, section.endKm);
    return coordinates ? [{ id, section, coordinates }] : [];
  });
}

export type SlopeColorPath = { level: ProfileSlopeLevel; color: string; coordinates: CourseProfileSample['coordinate'][] };
/** 그래프의 경사 색 구간을 같은 거리 경계로 잘라 지도 코스선에 칠할 선으로 만든다. */
export function slopeColorPaths(samples: readonly CourseProfileSample[], runs: readonly ProfileColorRun[]): SlopeColorPath[] {
  return runs.flatMap(run => {
    const coordinates = profilePathBetween(samples, run.startKm, run.endKm);
    return coordinates ? [{ level: run.level, color: PROFILE_SLOPE_COLORS[run.level], coordinates }] : [];
  });
}

function profilePathBetween(samples: readonly CourseProfileSample[], startKm: number, endKm: number) {
  const start = profileSampleAtDistance(samples, startKm);
  const end = profileSampleAtDistance(samples, endKm);
  if (!start || !end || start.elevationMeters === null || end.elevationMeters === null) return null;
  const middle = samples.filter(point => point.distanceKm > startKm && point.distanceKm < endKm);
  if (middle.some(point => point.elevationMeters === null || point.slopePercent === null)) return null;
  return [start.coordinate, ...middle.map(point => point.coordinate), end.coordinate];
}

export function profileSlopeDirection(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? '경사 정보 없음' : value > 0 ? '오르막' : value < 0 ? '내리막' : '평지';
}
