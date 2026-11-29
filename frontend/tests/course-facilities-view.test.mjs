import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { coursePhotoSpotDisplay } from '../src/utils/coursePhotoSpotDisplay.ts';

// 브라우저 조작과 별개로 실제 컴포넌트의 상태별 안내·목록 출력을 검증한다.
const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' });
after(() => server.close());
const { CourseSpots } = await server.ssrLoadModule('/src/pages/CourseDetailPage/components/CourseSpots.tsx');
const waterSpot = {
  id: 'facility-100', courseId: 'test-course', kind: 'water', name: '시험 샘터',
  coordinate: [127.02, 37.7], facilityId: 100, distanceMeters: 123.4, sourceDate: '2024-05-22',
  photoCount: 3, reviewCount: 2,
  communityTarget: { mountainId: '2', targetType: 'FACILITY', targetId: '100' },
};
function render(overrides = {}) {
  return renderToStaticMarkup(createElement(CourseSpots, {
    spots: [], category: 'water', restrooms: { status: 'success', spots: [] },
    shelters: { status: 'success', spots: [] }, onRetryShelters() {},
    userSpots: { status: 'success', spots: [] }, onRetryUserSpots() {},
    water: { status: 'success', spots: [] }, onRetryRestrooms() {}, onRetryWater() {}, onCategory() {}, onOpen() {},
    ...overrides,
  }));
}

test('음수대 빈 결과는 0곳과 범위 안내를 표시한다', () => {
  const html = render();
  assert.match(html, /음수대 · 0곳/);
  assert.match(html, /조회된 음수대가 없어요/);
  assert.match(html, /음용 적합 여부는 확인되지 않았어요/);
  assert.doesNotMatch(html, /음수대 1|course-spot-card/);
});

test('선택한 OSM 음식점에 카카오 주소와 이동 상세를 표시한다', () => {
  const place = {
    id: 'osm-poi-101', courseId: 'db-7', kind: 'cafe', name: '능선 카페',
    coordinate: [126.9846, 37.6599],
  };
  const html = render({ category: 'food', spots: [place], selectedId: place.id, foodDetail: { status: 'success', detail: {
    available: true, matched: true, roadAddress: '서울 은평구 대서문길 10', address: '서울 은평구 진관동 1',
    category: '음식점 > 한식', phone: '02-123-4567', kakaoMapUrl: 'https://place.map.kakao.com/10',
    walking: { durationSeconds: 780, distanceMeters: 950, kakaoMapUrl: 'https://map.kakao.com/walk' },
    publicTransit: { durationSeconds: 1260, distanceMeters: 2300, transfers: 1, fareWon: 1500 },
  } } });
  assert.match(html, /음식점/);
  assert.match(html, /data-category="food"/);
  assert.match(html, /aria-label="능선 카페 상세 정보"/);
  assert.match(html, /카페/);
  assert.match(html, /능선 카페/);
  assert.doesNotMatch(html, /출처|OpenStreetMap/);
  assert.match(html, /서울 은평구 대서문길 10/);
  assert.match(html, /02-123-4567/);
  assert.match(html, /도보 13분 · 950m/);
  assert.match(html, /대중교통 21분 · 환승 1회 · 1,500원/);
  assert.match(html, /카카오맵에서 보기/);
  assert.doesNotMatch(html, /126\.9846, 37\.6599/);
  assert.doesNotMatch(html, /course-spot-card/);
  assert.doesNotMatch(html, /지도에 표시된 음식점이나 카페 아이콘/);
});

test('카카오 상세 조회 중·실패·주소 없음은 OSM 선택을 유지하며 안내한다', () => {
  const place = { id: 'osm-poi-101', courseId: 'db-7', kind: 'restaurant', name: '능선 식당', coordinate: [126.9846, 37.6599] };
  assert.match(render({ category: 'food', spots: [place], selectedId: place.id, foodDetail: { status: 'loading' } }), /상세 정보를 불러오는 중/);
  assert.match(render({ category: 'food', spots: [place], selectedId: place.id, foodDetail: { status: 'error', message: '조회 실패' } }), /조회 실패/);
  const html = render({ category: 'food', spots: [place], selectedId: place.id, foodDetail: { status: 'success', detail: {
    available: false, matched: false, roadAddress: null, address: null, category: null, phone: null,
    kakaoMapUrl: 'https://map.kakao.com/link/map/37.6599,126.9846', walking: null, publicTransit: null,
  } } });
  assert.match(html, /126\.9846, 37\.6599/);
  assert.match(html, /이동 정보를 확인하지 못했어요/);
});

test('사진 스팟은 조회 상태와 실제 이름·사진 수를 표시한다', () => {
  for (const [userSpots, text] of [
    [{ status: 'loading' }, /사용자 스팟을 불러오는 중/],
    [{ status: 'error', message: '연결 실패' }, /사용자 스팟 다시 조회/],
    [{ status: 'unavailable' }, /사용자 스팟 조회를 준비 중/],
  ]) {
    const html = render({ category: 'photo', userSpots });
    assert.match(html, text);
    assert.doesNotMatch(html, /사진 스팟 · 0곳|아직 등록된 스팟/);
  }
  const spot = { id: 'USER_SPOT:7', name: '전망 바위', kind: 'photo', photoCount: 3, reviewCount: 2 };
  const html = render({ category: 'photo', spots: [spot], userSpots: { status: 'success', spots: [spot] } });
  assert.match(html, /사진 스팟 · 1곳/);
  assert.match(html, /전망 바위/);
  assert.match(html, /사진 3장 · 후기 2개/);
  assert.doesNotMatch(html, /화면 예시/);
});

test('예시가 있어도 실제 빈 결과는 0곳이며 오류 화면에 예시 목록이 섞이지 않는다', () => {
  const examples = [{ id: 'example', name: '사진 스팟 1', kind: 'photo', example: true }];
  for (const actual of [{ status: 'success', spots: [] }, { status: 'error', message: '조회 실패' }]) {
    const userSpots = coursePhotoSpotDisplay(actual, examples, false);
    const html = render({ category: 'photo', userSpots, spots: userSpots.status === 'success' ? userSpots.spots : [] });
    assert.doesNotMatch(html, /사진 스팟 1|course-spot-card/);
    assert.match(html, actual.status === 'success' ? /사진 스팟 · 0곳/ : /사용자 스팟 다시 조회/);
  }
  const userSpots = coursePhotoSpotDisplay({ status: 'loading' }, examples, true);
  const html = render({ category: 'photo', userSpots, spots: userSpots.spots });
  assert.match(html, /사진 스팟 1/);
  assert.match(html, /지도 표시 위치는 화면 예시입니다/);
});

test('음수대 로딩·오류·미연결은 0건으로 단정하지 않고 각각 안내한다', () => {
  for (const [water, text] of [
    [{ status: 'loading' }, /주변 음수대를 불러오는 중/],
    [{ status: 'error', message: '조회 실패' }, /음수대 다시 조회/],
    [{ status: 'unavailable' }, /이 코스의 음수대 조회를 준비 중/],
  ]) {
    const html = render({ water });
    assert.match(html, text);
    assert.doesNotMatch(html, /음수대 · 0곳|조회된 음수대가 없어요/);
  }
});

test('실제 음수대는 이름·거리와 선택 상태만 표시한다', () => {
  const html = render({ spots: [waterSpot], water: { status: 'success', spots: [waterSpot] }, selectedId: waterSpot.id });
  assert.match(html, /시험 샘터 커뮤니티 상세 보기/);
  assert.match(html, /data-spot-id="facility-100"/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /경로까지 약 123m/);
  assert.match(html, /사진 3장 · 후기 2개/);
  assert.doesNotMatch(html, /자료 기준|현장 상태는 다를 수 있어요/);
});

test('전체 탭에서 화장실 오류가 발생해도 성공한 음수대 목록을 유지한다', () => {
  const html = render({ category: 'all', spots: [waterSpot],
    water: { status: 'success', spots: [waterSpot] }, restrooms: { status: 'error', message: '화장실 조회 실패' } });
  assert.match(html, /화장실 다시 조회/);
  assert.match(html, /음수대 · 시험 샘터/);
  assert.doesNotMatch(html, /전체 · 1곳/); // 일부 요청 실패 상태의 수를 전체 개수로 확정하지 않는다.
});

test('쉼터도 로딩·실패·미연결·빈 결과를 구분하며 실제 좌표의 시설을 선택한다', () => {
  for (const [shelters, expected] of [
    [{ status: 'loading' }, /주변 쉼터를 불러오는 중/],
    [{ status: 'error', message: '조회 실패' }, /쉼터 다시 조회/],
    [{ status: 'unavailable' }, /이 코스의 쉼터 조회를 준비 중/],
    [{ status: 'success', spots: [] }, /조회된 쉼터가 없어요/],
  ]) {
    const html = render({ category: 'shelter', shelters });
    assert.match(html, expected);
    if (shelters.status !== 'success') assert.doesNotMatch(html, /쉼터 · 0곳/);
  }
  const shelter = { ...waterSpot, id: 'facility-101', facilityId: 101, kind: 'shelter', name: '시험 파고라' };
  const html = render({ category: 'shelter', spots: [shelter], selectedId: shelter.id,
    shelters: { status: 'success', spots: [shelter] } });
  assert.match(html, /시험 파고라 커뮤니티 상세 보기/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /data-spot-id="facility-101"/);
});

test('전체 탭의 세 시설이 모두 빈 결과이면 빈 상태를 표시하고 일부 실패이면 개수를 확정하지 않는다', () => {
  assert.match(render({ category: 'all' }), /아직 등록된 스팟이 없어요/);
  const html = render({ category: 'all', shelters: { status: 'error', message: '조회 실패' } });
  assert.match(html, /쉼터 다시 조회/);
  assert.doesNotMatch(html, /전체 · 0곳|아직 등록된 스팟이 없어요/);
});
