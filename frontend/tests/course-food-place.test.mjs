import assert from 'node:assert/strict';
import test from 'node:test';
import { courseFoodPlaceUrl, parseCourseFoodPlaceDetail } from '../src/api/courseFoodPlace.ts';

test('음식점 상세 URL은 코스와 OSM 장소 식별 정보를 보존한다', () => {
  const url = new URL(courseFoodPlaceUrl(7, {
    name: '산 아래 식당', kind: 'restaurant', coordinate: [126.9846, 37.6599],
  }, 'https://api.example.com/'));
  assert.equal(url.pathname, '/api/v1/courses/7/food-place-detail');
  assert.equal(url.searchParams.get('name'), '산 아래 식당');
  assert.equal(url.searchParams.get('kind'), 'restaurant');
  assert.equal(url.searchParams.get('longitude'), '126.9846');
  assert.equal(url.searchParams.get('latitude'), '37.6599');
});

test('카카오 장소와 도보·대중교통 부분 응답을 검증한다', () => {
  const detail = parseCourseFoodPlaceDetail({ success: true, data: {
    available: true, matched: true, roadAddress: '서울 은평구 대서문길 10', address: '서울 은평구 진관동 1',
    category: '음식점 > 한식', phone: '02-123-4567', kakaoMapUrl: 'https://place.map.kakao.com/10',
    walking: { durationSeconds: 780, distanceMeters: 950, kakaoMapUrl: 'https://map.kakao.com/walk' },
    publicTransit: { durationSeconds: 1260, distanceMeters: 2300, transfers: 1, fareWon: 1500 },
  }});
  assert.equal(detail.roadAddress, '서울 은평구 대서문길 10');
  assert.equal(detail.walking?.durationSeconds, 780);
  assert.equal(detail.publicTransit?.transfers, 1);

  const partial = parseCourseFoodPlaceDetail({ success: true, data: {
    available: true, matched: false, roadAddress: null, address: null, category: null, phone: null,
    kakaoMapUrl: 'https://map.kakao.com/link/map/37.6,126.9', walking: null, publicTransit: null,
  }});
  assert.equal(partial.matched, false);
  assert.equal(partial.walking, null);
});

test('위험한 URL이나 잘못된 시간 값은 응답 오류로 거부한다', () => {
  assert.throws(() => parseCourseFoodPlaceDetail({ success: true, data: {
    available: true, matched: true, roadAddress: null, address: null, category: null, phone: null,
    kakaoMapUrl: 'javascript:alert(1)', walking: null, publicTransit: null,
  }}), /형식/);
  assert.throws(() => parseCourseFoodPlaceDetail({ success: true, data: {
    available: true, matched: true, roadAddress: null, address: null, category: null, phone: null,
    kakaoMapUrl: 'https://map.kakao.com', walking: { durationSeconds: -1, distanceMeters: 1, kakaoMapUrl: null }, publicTransit: null,
  }}), /형식/);
});
