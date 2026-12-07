import assert from 'node:assert/strict';
import test from 'node:test';
import { courseAnalysisUrl, loadCourseAnalysis, parseCourseAnalysisProfile } from '../src/api/courseAnalysis.ts';
import { detailAnalysisView, detailRouteLabel, courseProfileAxes, formatProfileValue,
  summarizeProfileSlope, profileSlopeSectionAt, profileSlopeDirection, topSteepProfileSections,
  courseProfilePlot, steepProfilePaths, slopeColorPaths, selectCourseProfile, profileMatchesCourseRoute } from '../src/utils/courseDetailAnalysis.ts';
import { developmentAnalysisReference } from '../src/utils/courseComparison.ts';
import { analysis, noAnalysis, profile, envelope, fullCoverageAnalysis, fullCoverageProfile } from './fixtures/course-analysis.mjs';

const reference = { courseId: 1, mountainId: 1, development: true };
test('실제 경로의 지도 안내 라벨을 숨기고 기존 분석 라벨은 유지한다', () => {
  const readyView = { samples: [{}], development: true };
  assert.equal(detailRouteLabel({ routeSource: {} }, { status: 'loading' }, readyView), null);
  assert.equal(detailRouteLabel({}, { status: 'loading' }, { samples: [], development: true }), '분석 경로 조회 중');
  assert.equal(detailRouteLabel({}, { status: 'error' }, { samples: [], development: true }), '분석 경로 없음');
  assert.equal(detailRouteLabel({}, { status: 'success' }, readyView), '개발용 예시 경로');
  assert.equal(detailRouteLabel({}, { status: 'success' }, { ...readyView, development: false }), null);
});
const course = { id: 'bukhansan-baegundae', analysisReference: reference, backendCourseId: 2,
  distanceKm: 99, peakElevationMeters: 9999, routeCoordinates: [[0, 0], [1, 1]] };
const originalFetch = globalThis.fetch;
function intercept(t, handler) {
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = handler;
}
const json = data => new Response(JSON.stringify(data));

test('단일 요약 주소는 양의 안전한 정수만 받으며 API base의 끝 슬래시를 정리한다', () => {
  assert.equal(courseAnalysisUrl(1, 'http://localhost:8080///'), 'http://localhost:8080/api/v1/courses/1/analysis');
  for (const id of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1', null]) assert.throws(() => courseAnalysisUrl(id));
});

test('시설용 ID 대신 분석용 ID로 조회하고 같은 분석 ID의 원본 프로필을 읽는다', async t => {
  const calls = [];
  intercept(t, async (url, options) => {
    calls.push(url); assert.equal(options.cache, 'no-store');
    assert.deepEqual(options.headers, { Accept: 'application/json' });
    return json(url.endsWith('/analysis') ? envelope(analysis()) : profile());
  });
  const result = await loadCourseAnalysis(course.analysisReference);
  assert.deepEqual(calls, ['http://localhost:8080/api/v1/courses/1/analysis', 'http://localhost:8080/api/v1/course-analyses/101/profile']);
  assert.equal(result.analysis.courseId, 1);
  assert.equal(result.profile.samples.length, 4);
  assert.equal(result.profileError, null);
});

test('산·코스 ID가 다른 응답과 잘못된 요청은 프로필 조회 전에 거절한다', async t => {
  let count = 0;
  intercept(t, async () => { count++; return json(envelope(analysis(2))); });
  await assert.rejects(loadCourseAnalysis(reference), /산·코스/);
  assert.equal(count, 1);
  intercept(t, async () => json(envelope(analysis(1, { mountainId: 2 }))));
  await assert.rejects(loadCourseAnalysis(reference), /산·코스/);
  intercept(t, async () => assert.fail('유효하지 않은 연결은 요청하지 않는다'));
  await assert.rejects(loadCourseAnalysis({ ...reference, courseId: 0 }));
  await assert.rejects(loadCourseAnalysis({ ...reference, mountainId: -1 }));
});

test('분석 미존재는 NO_DATA로 보존하며 프로필 요청을 생략한다', async t => {
  let count = 0;
  intercept(t, async () => { count++; return json(envelope(noAnalysis(1))); });
  const loaded = await loadCourseAnalysis(reference);
  assert.equal(count, 1); assert.equal(loaded.analysis.qualityStatus, 'NO_DATA');
  assert.equal(loaded.profile, null);
  const view = detailAnalysisView(course, { status: 'success', data: loaded });
  assert.deepEqual(view.samples, []); assert.deepEqual(view.routeCoordinates, []);
  assert.equal(view.analysis.metrics.distanceMeters, null);
});

test('PARTIAL·OUTDATED와 분석 버전·설정을 요약과 프로필에 유지한다', async t => {
  for (const qualityStatus of ['PARTIAL', 'OUTDATED']) {
    const value = analysis(1, { qualityStatus, currentCourseVersion: qualityStatus === 'OUTDATED' ? 2 : 1 });
    intercept(t, async url => json(url.endsWith('/analysis') ? envelope(value) : profile(value)));
    const loaded = await loadCourseAnalysis(reference);
    assert.equal(loaded.profile.analysis.qualityStatus, qualityStatus);
    assert.equal(loaded.profile.analysis.analyzedCourseVersion, 1);
    assert.equal(loaded.analysis.settings.verticalReference, null);
  }
});

test('프로필 실패·다른 분석 ID·버전 응답은 요약을 유지하고 경로만 비운다', async t => {
  for (const reply of [() => new Response('', { status: 503 }), () => json(profile(analysis(2))),
    () => json(profile(analysis(1, { currentCourseVersion: 2 })))]) {
    intercept(t, async url => url.endsWith('/analysis') ? json(envelope(analysis())) : reply());
    const loaded = await loadCourseAnalysis(reference);
    assert.equal(loaded.analysis.analysisId, 101); assert.equal(loaded.profile, null); assert.ok(loaded.profileError);
    assert.deepEqual(detailAnalysisView(course, { status: 'success', data: loaded }).routeCoordinates, []);
  }
});

test('HTTP·JSON·네트워크 오류 시 예시 분석으로 대체하지 않는다', async t => {
  for (const handler of [async () => new Response('', { status: 400 }), async () => new Response('', { status: 404 }), async () => new Response('', { status: 503 }),
    async () => new Response('invalid-json'), async () => { throw new TypeError('network'); }]) {
    intercept(t, handler); await assert.rejects(loadCourseAnalysis(reference));
  }
});

test('단일 조회의 시간 초과·화면 이탈 취소 후 이전 결과를 반환하지 않는다', async t => {
  intercept(t, (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  }));
  await assert.rejects(loadCourseAnalysis(reference, { timeoutMs: 1 }), /응답이 늦어/);
  const controller = new AbortController();
  const pending = loadCourseAnalysis(reference, { signal: controller.signal }); controller.abort();
  await assert.rejects(pending, error => error.name === 'AbortError');
});

test('617개 실제 산출물 형태와 100% 경계 오차를 단일 상세에서도 읽는다', async t => {
  const value = fullCoverageAnalysis(2);
  intercept(t, async url => json(url.endsWith('/analysis') ? envelope(value) : fullCoverageProfile(value)));
  const loaded = await loadCourseAnalysis({ ...reference, courseId: 2 });
  assert.equal(loaded.profile.samples.length, 617);
  assert.equal(loaded.analysis.coverage.distanceCoveragePercent, 100);
});

test('지도·그래프는 같은 샘플 좌표를 사용하며 결측·음수 경사·원본 정밀도를 보존한다', () => {
  const payload = profile(); payload.data.samples[1].slopePercent = -12.3456789;
  const stored = parseCourseAnalysisProfile(payload, analysis());
  const view = detailAnalysisView(course, { status: 'success', data: { analysis: stored.analysis, profile: stored, profileError: null } });
  assert.equal(view.samples[1].distanceKm, 0.5);
  assert.equal(view.samples[1].slopePercent, -12.3456789);
  assert.equal(view.samples[2].elevationMeters, null);
  assert.equal(view.samples[0].slopePercent, null);
  assert.deepEqual(view.routeCoordinates, stored.samples.map(s => s.coordinate));
  assert.equal(view.samples[1].coordinate, stored.samples[1].coordinate);
  assert.equal(view.development, true);
  for (const state of [{ status: 'loading' }, { status: 'error', message: '실패' }, { status: 'unavailable', message: '미연결' }]) {
    const empty = detailAnalysisView(course, state);
    assert.deepEqual(empty.samples, []); assert.deepEqual(empty.routeCoordinates, []); assert.equal(empty.analysis, null);
  }
});

test('거리 2자리·고도/경사 1자리로 표시하며 결측과 0·음수를 구별한다', () => {
  assert.equal(formatProfileValue(1.23456789, 'km', 2), '1.23 km');
  assert.equal(formatProfileValue(812.250997, 'm'), '812.3 m');
  assert.equal(formatProfileValue(-12.3456789, '%'), '-12.3%');
  assert.equal(formatProfileValue(0, '%'), '0.0%');
  for (const value of [null, undefined, NaN, Infinity]) assert.equal(formatProfileValue(value, 'm'), '—');
});

test('내리막·고도 음수·평평한 구간·전체 결측에 대해 유효한 축 범위를 구한다', () => {
  const samples = [
    { distanceKm: 0, elevationMeters: -35, slopePercent: null },
    { distanceKm: 8.5, elevationMeters: 1200, slopePercent: -75.25 },
    { distanceKm: 11.2, elevationMeters: null, slopePercent: 33.5 },
  ];
  const axes = courseProfileAxes(samples);
  assert.ok(axes.slopeMin < -75.25 && axes.slopeMax > 33.5);
  assert.ok(axes.elevationMin < -35 && axes.elevationMax > 1200 && axes.distanceMax === 11.2);
  for (const points of [[], [{ distanceKm: 0, elevationMeters: null, slopePercent: null }],
    [{ distanceKm: 1, elevationMeters: 500, slopePercent: 0 }]]) {
    const a = courseProfileAxes(points);
    assert.ok(Object.values(a).every(Number.isFinite));
    assert.ok(a.elevationMin < a.elevationMax && a.slopeMin < a.slopeMax && a.distanceMax > 0);
  }
  const many = Array.from({ length: 100_000 }, (_, index) => ({ distanceKm: index, elevationMeters: index, slopePercent: -index }));
  assert.ok(courseProfileAxes(many).slopeMin < -99_999);
});

test('운영 빌드는 개발 시드 ID를 연결하지 않으며 개발용 세 코스 ID는 기존 비교와 같다', () => {
  for (const [name, id] of [['bukhansan-baegundae', 1], ['daenammun', 2], ['bibong', 3]]) {
    assert.equal(developmentAnalysisReference(name, 'bukhansan', true).courseId, id);
    assert.equal(developmentAnalysisReference(name, 'bukhansan', false), undefined);
  }
});

const slopePoints = pairs => pairs.map(([meters, slopePercent], index) => ({
  distanceKm: meters / 1000, slopePercent, elevationMeters: 100 + index, coordinate: [127, 37],
}));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('강조 구간은 50m 평균의 절대 경사 상위 세 곳이며 오르막·내리막·경계와 원본을 보존한다', () => {
  const samples = slopePoints([[0, null], [50, 20], [100, -60], [150, 45], [200, -35], [250, 19.99]]);
  const sections = summarizeProfileSlope(samples);
  const original = structuredClone(sections);
  const top = topSteepProfileSections(sections, 20);
  assert.deepEqual(top.map(s => s.slopePercent), [-60, 45, -35]);
  assert.deepEqual(top.map(s => [s.startKm, s.endKm]), [[.05, .1], [.1, .15], [.15, .2]]);
  assert.deepEqual(sections, original);
  assert.deepEqual(topSteepProfileSections(sections, 60).map(s => s.slopePercent), [-60]);
});

test('급경사가 부족하면 실제 개수만 강조하고 동률은 출발점 순서이며 결측과 모르는 기준은 제외한다', () => {
  const sections = summarizeProfileSlope(slopePoints([[0, null], [50, -20], [100, 20], [150, null], [200, 19]]));
  assert.deepEqual(topSteepProfileSections(sections, 20).map(s => s.startKm), [0, .05]);
  assert.deepEqual(topSteepProfileSections(sections, 21), []);
  for (const threshold of [null, 0, -1, NaN, Infinity]) assert.deepEqual(topSteepProfileSections(sections, threshold), []);
  for (const section of [
    { startKm: 0, endKm: 0, slopePercent: 100 },
    { startKm: -.05, endKm: 0, slopePercent: 100 },
    { startKm: 0, endKm: .05, slopePercent: NaN },
  ]) assert.deepEqual(topSteepProfileSections([section], 20), []);
});

test('50m 경사는 샘플 개수가 아닌 구간 거리로 가중하며 긴 구간은 경계에서 나눈다', () => {
  const samples = slopePoints([[0, null], [10, 100], [50, 0], [90, -20], [120, 20]]);
  const original = structuredClone(samples);
  const sections = summarizeProfileSlope(samples);
  assert.equal(sections.length, 3);
  assert.deepEqual(sections.map(s => [s.startKm, s.endKm]), [[0, .05], [.05, .1], [.1, .12]]);
  [20, -12, 20].forEach((value, index) => near(sections[index].slopePercent, value));
  assert.deepEqual(samples, original);
  const long = summarizeProfileSlope(slopePoints([[0, null], [125, -35]]));
  assert.deepEqual(long.map(s => s.slopePercent), [-35, -35, -35]);
  assert.equal(long.at(-1).endKm, .125);
});

test('같은 50m 구간 안의 결측도 잇거나 0으로 채우지 않고 유효 부분을 별도로 요약한다', () => {
  const samples = slopePoints([[0, null], [10, 20], [20, null], [30, null], [40, -10]]);
  samples[2].elevationMeters = null;
  const sections = summarizeProfileSlope(samples);
  assert.deepEqual(sections, [
    { startKm: 0, endKm: .01, slopePercent: 20 },
    { startKm: .03, endKm: .04, slopePercent: -10 },
  ]);
  assert.equal(profileSlopeSectionAt(sections, .02), null);
  assert.equal(profileSlopeSectionAt(sections, .03), sections[1]);
  assert.equal(profileSlopeSectionAt(sections, .04), sections[1]);
  assert.equal(profileSlopeSectionAt(sections, .05), null);
});

test('선택 경계는 화면에서 새로 시작하는 구간이고 0·음수·결측의 방향과 원본 축을 구분한다', () => {
  const samples = slopePoints([[0, null], [50, 5], [100, -10]]);
  const sections = summarizeProfileSlope(samples);
  assert.equal(profileSlopeSectionAt(sections, .05), sections[1]);
  assert.equal(profileSlopeSectionAt(sections, .05001), sections[1]);
  assert.equal(profileSlopeSectionAt([], 0), null);
  assert.deepEqual([null, NaN, 0, -20, 20].map(profileSlopeDirection), ['경사 정보 없음', '경사 정보 없음', '평지', '내리막', '오르막']);
  samples[1].slopePercent = 1000;
  assert.ok(courseProfileAxes(samples).slopeMax > 1000);
  const summaryAxes = courseProfileAxes(samples, [5, -10]);
  assert.ok(summaryAxes.slopeMax < 1000 && summaryAxes.slopeMin < -10);
});

test('표시용 100m 평균으로 고른 띠와 지도 구간은 끝점과 굴곡을 공유하고 지도 선택은 같은 평균을 읽는다', () => {
  const samples = slopePoints([[0, null], [50, 5], [125, 31], [150, 43], [225, 39], [260, -40]]);
  samples.forEach((point, i) => { point.coordinate = [127 + i * .001, 37 + i % 2 * .001]; });
  const original = structuredClone(samples);
  const plot = courseProfilePlot(samples, 20);
  assert.deepEqual(plot.slopeSections.map(s => [s.startKm, s.endKm]), [[0, .1], [.1, .2], [.2, .26]]);
  const [path] = steepProfilePaths(samples, plot.highlightedSections);
  assert.equal(path.section, plot.slopeSections[1]);
  assert.deepEqual(path.coordinates.slice(1, -1), [samples[2].coordinate, samples[3].coordinate]);
  const selected = selectCourseProfile(samples, 3, plot, true, .15);
  assert.equal(selected.activeSteepSection, path.section);
  near(selected.slopeSection.slopePercent, 38);
  assert.deepEqual(selected.sample.coordinate, samples[3].coordinate);
  const noRawPoint = slopePoints([[0, null], [250, 38]]);
  noRawPoint[1].coordinate = [127.005, 37];
  const sparsePlot = courseProfilePlot(noRawPoint, 20);
  const interpolated = selectCourseProfile(noRawPoint, 1, sparsePlot, true, .15);
  assert.equal(interpolated.activeSteepSection, sparsePlot.slopeSections[1]);
  near(interpolated.sample.coordinate[0], 127.003);
  assert.deepEqual(samples, original);
});

test('지도 강조는 결측을 건너지 않고 분석 시점과 현재 코스 버전이 같은 실제 경로에만 연결한다', () => {
  const samples = slopePoints([[0, null], [50, 35], [100, null], [120, null], [200, -30]]);
  samples[2].elevationMeters = null;
  const plot = courseProfilePlot(samples, 20);
  assert.deepEqual(steepProfilePaths(samples, plot.highlightedSections).map(({ section }) =>
    [section.startKm, section.endKm]), [[0, .05], [.12, .2]]);
  assert.equal(selectCourseProfile(samples, 2, plot, true).slopeSection, null);
  const actual = { ...course, id: 'db-2', routeSource: {}, courseVersion: 1, analysisReference: { ...reference, courseId: 2 } };
  const valid = analysis(2, { sourceKind: 'unknown' });
  assert.equal(profileMatchesCourseRoute(actual, valid), true);
  for (const different of [{ currentCourseVersion: 2 }, { analyzedCourseVersion: 2 }, { mountainId: 3 },
    { courseId: 3 }, { qualityStatus: 'OUTDATED' }, { sourceKind: 'development' }]) {
    assert.equal(profileMatchesCourseRoute(actual, { ...valid, ...different }), false);
  }
  assert.equal(profileMatchesCourseRoute({ ...actual, courseVersion: 2 }, valid), false);
  assert.equal(profileMatchesCourseRoute({ ...actual, routeSource: undefined }, valid), false);
});

test('첫 샘플·전체 결측·길이 0·무효 값은 평균 경사를 만들지 않으며 큰 프로필도 처리한다', () => {
  for (const points of [[], slopePoints([[0, 123]]), slopePoints([[0, null], [10, null]]),
    slopePoints([[0, null], [0, 10]]), slopePoints([[0, null], [10, Infinity]])]) {
    assert.deepEqual(summarizeProfileSlope(points), []);
  }
  for (const interval of [0, -1, NaN, Infinity]) assert.throws(() => summarizeProfileSlope([], interval), RangeError);
  const many = slopePoints(Array.from({ length: 100_000 }, (_, i) => [i * 10, i === 0 ? null : i % 2 ? 10 : -10]));
  const sections = summarizeProfileSlope(many);
  assert.equal(sections.length, 20_000);
  assert.ok(sections.every(s => Number.isFinite(s.slopePercent) && s.endKm > s.startKm));
  near(sections.reduce((sum, s) => sum + s.endKm - s.startKm, 0), 999.99);
});

test('상세 지도 코스선은 그래프와 같은 경사 색 구간 경계로 잘리고 결측 구간은 칠하지 않는다', () => {
  const samples = [0, 1, 2, 3, 4, 5, 6].map(i => ({ distanceKm: i / 10, elevationMeters: i === 4 ? null : 100 + i * 20,
    slopePercent: [null, 5, 30, 30, null, null, 5][i], coordinate: [127 + i * .001, 37] }));
  const plot = courseProfilePlot(samples, 20);
  const paths = slopeColorPaths(samples, plot.colorRuns);
  assert.deepEqual(plot.colorRuns.map(run => [run.startKm, run.endKm, run.level]), [[0, .1, 'mid'], [.1, .2, 'hard'], [.2, .3, 'steep'], [.5, .6, 'easy']]);
  assert.deepEqual(paths.map(path => [path.level, path.color, path.coordinates.length]),
    [['mid', '#e0a526', 2], ['hard', '#e0702a', 2], ['steep', '#c8382b', 2], ['easy', '#2e9e6a', 2]]);
  assert.deepEqual(paths[2].coordinates, [[127.002, 37], [127.003, 37]]);
});
