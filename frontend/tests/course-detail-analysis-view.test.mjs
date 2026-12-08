import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as chartCore from 'echarts/core';
import * as chartTypes from 'echarts/charts';
import * as chartComponents from 'echarts/components';
import * as chartRenderers from 'echarts/renderers';
import * as profileUtils from '../src/utils/courseProfile.ts';
import * as analysisUtils from '../src/utils/courseDetailAnalysis.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, loadEnv } from 'vite';
import { analysis, profile, noAnalysis } from './fixtures/course-analysis.mjs';
import { detailAnalysisView, courseProfilePlot, selectCourseProfile } from '../src/utils/courseDetailAnalysis.ts';
import { steepSlopeThreshold } from '../src/utils/courseComparison.ts';

const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
after(() => server.close());
const { CourseAnalysis } = await server.ssrLoadModule('/src/pages/CourseDetailPage/components/CourseAnalysis.tsx');
const { CourseAnalysisStatus } = await server.ssrLoadModule('/src/pages/CourseDetailPage/components/CourseAnalysisStatus.tsx');
const { ComparisonAnalysisStatus } = await server.ssrLoadModule('/src/pages/CartPage/components/ComparisonAnalysisStatus.tsx');
const { ComparisonMetricsScreen } = await server.ssrLoadModule('/src/pages/CartPage/components/ComparisonMetricsScreen.tsx');
const { courseFixtures } = await server.ssrLoadModule('/src/api/courseMock.ts');
const { cartCatalog } = await server.ssrLoadModule('/src/pages/CartPage/catalog.ts');
const { loadCourseDetailData } = await server.ssrLoadModule('/src/api/courseDetailMock.ts');
const course = courseFixtures.find(c => c.id === 'bukhansan-baegundae');
const env = loadEnv('development', process.cwd(), 'VITE_');
const localAnalysisCourseId = Number(env.VITE_MOCK_BAEGUNDAE_ANALYSIS_COURSE_ID);
const localAnalysisMountainId = Number(env.VITE_MOCK_BAEGUNDAE_ANALYSIS_MOUNTAIN_ID);
const localAnalysisConfigured = Number.isSafeInteger(localAnalysisCourseId) && localAnalysisCourseId > 0
  && Number.isSafeInteger(localAnalysisMountainId) && localAnalysisMountainId > 0;
const data = { course: { ...course, distanceKm: 99, elevationGainMeters: 9999 }, spots: [] };
function render(state, selectedIndex = 0, distanceKm) {
  const analysisView = detailAnalysisView(data.course, state);
  const plot = courseProfilePlot(analysisView.samples, steepSlopeThreshold(analysisView.analysis));
  return renderToStaticMarkup(createElement(CourseAnalysis, {
    data, analysisState: state, analysisView, onRetryAnalysis() {}, plot, mapLinked: true,
    reviews: [], reviewTotal: 0,
    selection: selectCourseProfile(analysisView.samples, selectedIndex, plot, distanceKm !== undefined, distanceKm),
    onSelect() {},
  }));
}

test('상세의 급경사 비중은 등급만 표시하고 첨부된 설명과 분석 상태는 표시하지 않는다', () => {
  const value = analysis();
  value.metrics.steepSectionRatioPercent = 12.34567;
  value.settings.steepSlopeThresholdPercent = 20;
  value.settings.steepSlopeMethod = 'absolute_slope_gte_distance_weighted';
  const html = render({ status: 'success', data: { analysis: value, profile: profile(value).data, profileError: null } });
  assert.match(html, /급경사 비중 하/);
  assert.doesNotMatch(html, /급경사 12\.3%|12\.34567%|분석 상태 ·|현재 코스 v|급경사 비율은/);
});

function renderMetrics(thresholds, ratios = [0, 12.34567, null], gains = [789, 215.5, null], profileError = null) {
  const courses = cartCatalog.slice(0, 3);
  const analysisCourses = courses.map((course, index) => {
    const value = analysis(index + 1);
    value.settings.steepSlopeThresholdPercent = thresholds[index];
    value.settings.steepSlopeMethod = 'absolute_slope_gte_distance_weighted';
    value.metrics.steepSectionRatioPercent = ratios[index];
    value.metrics.elevationGainMeters = gains[index];
    return { id: course.id, name: course.name, shortName: course.shortName, color: course.color,
      development: false, analysis: value, profile: null, profileError: index === 0 ? profileError : null };
  });
  return renderToStaticMarkup(createElement(ComparisonMetricsScreen, {
    courses, analysisCourses, analysisState: { status: 'success', data: { mountainName: '북한산' } },
    onRetry() {}, onBack() {}, onCourseDetail() {}, onKeepCart() {}, onNavigate() {}, plannedHikes: [], onPlanHike() {},
  }));
}

test('비교표의 급경사 카드는 등급만 표시하고 퍼센트·숫자·비율 막대를 제거한다', () => {
  const html = renderMetrics([20, 20, 20]);
  const card = html.match(/<section class="cart-metric-card" aria-label="급경사 비중 비교">[\s\S]*?<\/section>/)?.[0];
  assert.ok(card);
  assert.equal((card.match(/data-steep-grade="하"/g) ?? []).length, 2);
  assert.match(card, /data-steep-grade="—"/);
  assert.doesNotMatch(card, /%|cart-metric-track|30|60/);
  assert.equal((html.match(/class="cart-metric-track"/g) ?? []).length, 5);
});

test('두세 코스의 상중하 경계와 결측을 독립적으로 표시하고 기준이 다르면 등급 비교를 만들지 않는다', () => {
  const html = renderMetrics([20, 20, 20], [29.99, 30, 60]);
  for (const grade of ['하', '중', '상']) assert.match(html, new RegExp(`data-steep-grade="${grade}"`));
  const incompatible = renderMetrics([20, 30, 20], [10, 50, 90]);
  assert.equal((incompatible.match(/data-steep-grade="—"/g) ?? []).length, 3);
  assert.doesNotMatch(incompatible, /data-steep-grade="[상중하]"/);
});

test('상세는 원본 전환과 안내 없이 표시 구간 평균을 읽고 강조 구간 선택 시만 범위를 표시한다', () => {
  const value = analysis(), stored = profile(value).data;
  value.settings.steepSlopeThresholdPercent = 30;
  value.settings.steepSlopeMethod = 'absolute_slope_gte_distance_weighted';
  const heights = [100, 125, 150, 178, 187];
  stored.samples = heights.map((height, index) => ({ ...stored.samples[0], distanceMeters: index * 50,
    elevationMeters: height, slopePercent: index ? [null, 20, 32, 56, 18][index] : null }));
  const state = { status: 'success', data: { analysis: value, profile: stored, profileError: null } };
  const html = render(state, 1);
  assert.match(html, /<dt>경사<\/dt><dd>\+26\.0%<span class="course-profile-readout__badge">가파름<\/span>/);
  assert.doesNotMatch(html, /af-checkbox|<dt>거리<\/dt>|평균 경사 \(100m\)/);
  assert.doesNotMatch(html, /원본 경사|50m 평균|경사 그래프 읽는 법|course-profile-guide|course-profile-chart--stacked|course-profile-selection/);
  assert.match(render(state, 3, .15), /0\.10–0\.20 km · 오르막 37\.0%/);
});

function renderProfileChart(samples, plot, options = {}) {
  const source = readFileSync(new URL('../src/components/chart/CourseProfileChart.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  chartCore.use([chartTypes.LineChart, chartComponents.AriaComponent,
    chartComponents.GridComponent, chartComponents.MarkLineComponent, chartComponents.MarkAreaComponent, chartComponents.MarkPointComponent,
    chartComponents.VisualMapPiecewiseComponent, chartRenderers.SVGRenderer]);
  const size = { width: options.width ?? 350, height: 240 };
  const chart = chartCore.init(null, null, { renderer: 'svg', ssr: true, ...size });
  const resize = chart.resize.bind(chart);
  // SSR에는 크기를 재측정할 DOM이 없으므로 컴포넌트의 resize도 지정 크기를 사용한다.
  chart.resize = () => resize(size);
  const effects = [];
  let refIndex = 0;
  const modules = {
    react: { useMemo: f => f(), useRef: value => ({ current: refIndex++ === 0 ? {} : value }),
      useEffect: effect => effects.push(effect) },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    'echarts/core': { ...chartCore, init: () => chart }, 'echarts/charts': chartTypes,
    'echarts/components': chartComponents, 'echarts/renderers': chartRenderers,
    '../../utils/courseProfile': profileUtils, '../../utils/courseDetailAnalysis': analysisUtils,
  };
  const context = vm.createContext({ exports: {}, require: name => {
    assert.ok(name in modules, name); return modules[name];
  }, ResizeObserver: class { observe() {} disconnect() {} } });
  try {
    vm.runInContext(compiled, context);
    const selection = selectCourseProfile(samples, options.index ?? 0, plot, options.selected ?? false, options.km);
    const element = context.exports.CourseProfileChart({ samples, onSelect() {}, plot, selection });
    effects.forEach(effect => effect());
    return { svg: chart.renderToSVGString(), option: chart.getOption(), element };
  } finally { chart.dispose(); }
}

const PROFILE_SLOPE_COLORS = { easy: '#2e9e6a', mid: '#e0a526', hard: '#e0702a', steep: '#c8382b' };

test('고도 하나의 축에 선·면 색으로 100m 경사 단계를 칠하고 선택 위치와 강조 구간을 일치시킨다', () => {
  const samples = Array.from({ length: 52 }, (_, i) => ({ distanceKm: i / 10,
    elevationMeters: 150 + i * 6, slopePercent: i ? (i === 9 ? 37 : i === 10 ? -44 : 8) : null,
    coordinate: [127 + i * .001, 37] }));
  const plot = courseProfilePlot(samples, 20);
  const { svg, option } = renderProfileChart(samples, plot, { width: 280, index: 9, selected: true, km: .85 });
  assert.equal(option.grid.length, 1);
  assert.equal(option.yAxis.length, 1);
  assert.equal(option.series.some(series => series.id === 'slope'), false);
  assert.deepEqual(plot.colorRuns.map(run => run.level), ['easy', 'mid', 'easy']);
  assert.deepEqual(option.visualMap[0].pieces.map(piece => [piece.gte, piece.lte, piece.color]),
    plot.colorRuns.map(run => [run.startKm, run.endKm, PROFILE_SLOPE_COLORS[run.level]]));
  const elevation = option.series.find(series => series.id === 'elevation');
  assert.deepEqual(elevation.markArea.data.map(pair => pair.map(point => point.xAxis)), [[.8, .9]]);
  assert.deepEqual(option.series.find(series => series.id === 'elevation-selection').data, [[.85, 201]]);
  assert.equal(elevation.markPoint.data[0].coord[1], 456);
  for (const color of ['#2e9e6a', '#e0a526']) assert.match(svg, new RegExp(color, 'i'));
});

test('결측 구간은 회색으로 두고 선을 잇지 않으며 쓰인 단계만 범례에 표시한다', () => {
  const samples = [0, 1, 2, 3, 4, 5].map(i => ({ distanceKm: i / 10, elevationMeters: i === 2 ? null : 100 + i * 30,
    slopePercent: [null, 40, null, null, -30, 6][i], coordinate: [127 + i * .001, 37] }));
  const plot = courseProfilePlot(samples, 20);
  const { option, element } = renderProfileChart(samples, plot, { index: 2, selected: true });
  const elevation = option.series.find(series => series.id === 'elevation');
  assert.equal(elevation.connectNulls, false);
  assert.deepEqual(elevation.markArea.data, []);
  assert.deepEqual(plot.colorRuns, [{ startKm: 0, endKm: .1, level: 'steep' }, { startKm: .3, endKm: .5, level: 'easy' }]);
  assert.equal(option.visualMap[0].outOfRange.color, '#a9bab1');
  const legend = element.props.children[1];
  assert.deepEqual([...legend.props.children.map(item => item.props.children.slice(1).join(''))], ['완만', '급경사']);
});

test('경사 단계는 완만(내리막 포함)·보통·가파름·급경사 10% 고정 기준을 공유하고 끊긴 구간끼리는 평균하지 않는다', () => {
  assert.deepEqual([-0.1, 0, 9.9, 10, 19.9, 20, 29.9, 30].map(value => analysisUtils.profileSlopeLevel(value)),
    ['easy', 'easy', 'easy', 'mid', 'mid', 'hard', 'hard', 'steep']);
  assert.deepEqual(analysisUtils.profileColorRuns([
    { startKm: 0, endKm: .1, slopePercent: 40 }, { startKm: .5, endKm: .6, slopePercent: 0 },
  ]).map(run => run.level), ['steep', 'easy']);
});

test('비교표는 정상 상태의 부가 문구 없이 누적 상승고도를 상세와 같은 단위로 표시한다', () => {
  const html = renderMetrics([20, 30, 20]);
  const card = html.match(/<section class="cart-metric-card" aria-label="누적 상승고도 비교">[\s\S]*?<\/section>/)?.[0];
  assert.ok(card);
  assert.match(card, /789\.0 m/);
  assert.match(card, /215\.5 m/);
  assert.match(card, />—</);
  assert.doesNotMatch(html, /선택한 3개 코스|왕복 시간이 아니에요|급경사 구간의 비중을|확인되지 않은 값은|확인 필요|이 코스들 중 하나를|분석 상태에서/);
  assert.match(html, /담기 유지/);
  assert.match(html, /일정 등록|일정 연동 예정/);
  assert.equal((html.match(/data-steep-grade="—"/g) ?? []).length, 3);
  assert.match(renderMetrics([20, 20, 20], undefined, undefined, '프로필 조회 실패'), /일부 고도 프로필을 불러오지 못했어요.*다시 불러오기/);
});

test('연결된 개발용 코스는 상세 진입 가능하고 비교·상세의 분석 연결은 같으며 시설 ID는 별도다', async () => {
  for (const [id, db] of [['bukhansan-baegundae', localAnalysisConfigured ? localAnalysisCourseId : 1], ['daenammun', 2], ['bibong', 3]]) {
    const item = courseFixtures.find(c => c.id === id);
    assert.equal(item.detailAvailable, true); assert.equal(item.analysisReference.courseId, db);
    assert.deepEqual(item.analysisReference, cartCatalog.find(c => c.id === id).analysisReference);
    const base = await loadCourseDetailData({ mountainId: 'bukhansan', courseId: id }, new AbortController().signal);
    assert.equal('samples' in base, false);
  }
  assert.equal(course.backendCourseId, 2);
  assert.equal(course.analysisReference.courseId, localAnalysisConfigured ? localAnalysisCourseId : 1);
  assert.equal(course.analysisReference.mountainId, localAnalysisConfigured ? localAnalysisMountainId : 1);
});

test('API 요약·반올림된 원본 읽기 값과 개발용 경로 표시는 유지하고 삭제한 분석 상세는 숨긴다', () => {
  const value = analysis(), stored = profile(value).data;
  stored.samples[1].slopePercent = -12.3456789;
  const html = render({ status: 'success', data: { analysis: value, profile: stored, profileError: null } }, 1);
  assert.match(html, /1\.50 km/); assert.match(html, /812\.3 m/); assert.match(html, /-12\.3%/);
  assert.doesNotMatch(html, /분석 상태 ·|확인 필요/); assert.match(html, /실제 등산로 정보가 아니에요/);
  assert.doesNotMatch(html, /99\.00|9999|12\.3456789%/);
});

test('첫 구간 평균은 표시하되 고도·경사 결측을 0이나 문자열 null로 표시하지 않는다', () => {
  const value = analysis(), stored = profile(value).data;
  for (const index of [0, 2]) {
    const html = render({ status: 'success', data: { analysis: value, profile: stored, profileError: null } }, index);
    if (index === 0) assert.match(html, /142\.5%/);
    else assert.match(html, /—/);
    assert.doesNotMatch(html, /null%|null m|약 null/);
  }
});

test('로딩·미연결·오류·NO_DATA는 예시 그래프 없이 상태와 재시도를 구분한다', () => {
  for (const [state, text] of [
    [{ status: 'loading' }, /불러오는 중/],
    [{ status: 'unavailable', message: '아직 연결되지 않았어요' }, /아직 연결되지/],
    [{ status: 'error', message: '서버 연결 실패' }, /분석 다시 불러오기/],
    [{ status: 'success', data: { analysis: noAnalysis(1), profile: null, profileError: null } }, /표시할 분석 프로필이 없어요/],
  ]) {
    const html = render(state);
    assert.match(html, text); assert.match(html, /표시할 분석 프로필이 없어요/);
    assert.doesNotMatch(html, /role="slider"|9999|99\.00/);
  }
});

test('프로필 조회 실패와 재시도를 유지하고 삭제한 버전·분석 상세를 다시 표시하지 않는다', () => {
  const value = analysis(1, { qualityStatus: 'OUTDATED', currentCourseVersion: 2 });
  const html = render({ status: 'success', data: { analysis: value, profile: null, profileError: '조회 실패' } });
  assert.doesNotMatch(html, /이전 분석|현재 코스 v2|분석 코스 v1/);
  assert.match(html, /프로필을 불러오지 못/); assert.match(html, /분석 다시 불러오기/);
});

test('실제 코스의 성공 상태 설명을 제거해도 API 단위·품질 정보 자체는 유지한다', () => {
  for (const qualityStatus of ['PARTIAL', 'OUTDATED', 'NO_DATA']) {
    const value = analysis(1, { sourceKind: 'unknown', qualityStatus, qualityReasons: ['ASSUMED_ELEVATION_UNIT'] });
    value.settings.elevationUnitSource = 'assumed';
    const html = renderToStaticMarkup(createElement(CourseAnalysisStatus, {
      state: { status: 'success', data: { analysis: value, profile: null, profileError: null } },
      development: false, onRetry() {},
    }));
    assert.equal(html, '');
    assert.equal(value.settings.elevationUnitSource, 'assumed');
    assert.equal(value.qualityStatus, qualityStatus);
  }
});

test('비교 화면은 m·ft 가정을 코스별로 접힌 상태 바깥에 표시하고 확인된 코스는 구분한다', () => {
  const courses = ['대남문', '비봉', '백운대'].map((name, index) => {
    const value = analysis(index + 1, { sourceKind: 'unknown' });
    value.settings.elevationUnitSource = index < 2 ? 'assumed' : 'raster_metadata';
    value.settings.elevationUnit = index === 1 ? 'ft' : 'm';
    return { id: String(index), name, shortName: name, analysis: value, development: false, profileError: null };
  });
  const html = renderToStaticMarkup(createElement(ComparisonAnalysisStatus, {
    state: { status: 'success', data: {} }, courses, onRetry() {},
  }));
  const visible = html.slice(0, html.indexOf('<details'));
  assert.match(visible, /대남문<\/strong> · 원본 고도 단위를 m로 가정/);
  assert.match(visible, /비봉<\/strong> · 원본 고도 단위를 ft로 가정해 m로 환산/);
  assert.doesNotMatch(visible, /백운대/);
  assert.equal((visible.match(/검증 전 수치/g) ?? []).length, 2);
  assert.doesNotMatch(html, /개발용 예시 경로/);
});

test('비교하는 세 코스의 가정이 같으면 코스명을 묶어 안내를 한 번만 표시한다', () => {
  const courses = ['대남문', '비봉', '백운대'].map((name, index) => {
    const value = analysis(index + 1);
    value.settings.elevationUnitSource = 'assumed';
    return { id: String(index), name, shortName: name, analysis: value, development: false, profileError: null };
  });
  const html = renderToStaticMarkup(createElement(ComparisonAnalysisStatus, {
    state: { status: 'success', data: {} }, courses, onRetry() {},
  }));
  const visible = html.slice(0, html.indexOf('<details'));
  assert.match(visible, /대남문 · 비봉 · 백운대<\/strong>/);
  assert.equal((visible.match(/검증 전 수치/g) ?? []).length, 1);
});
