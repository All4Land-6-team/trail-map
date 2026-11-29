import type { CourseFoodPlace, FoodPlaceDetail } from '../types/courseDetail';

const FORMAT_ERROR = '음식점 상세 응답 형식이 올바르지 않아요. 다시 시도해 주세요.';
const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const nonnegativeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const nullableText = (value: unknown): value is string | null => value === null || typeof value === 'string';

function safeKakaoUrl(value: unknown, nullable = false): value is string | null {
  if (value === null && nullable) return true;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:')
      && (url.hostname === 'kakao.com' || url.hostname.endsWith('.kakao.com'));
  } catch {
    return false;
  }
}

export function courseFoodPlaceUrl(courseId: number, place: Pick<CourseFoodPlace, 'name' | 'kind' | 'coordinate'>,
  apiBaseUrl = API_BASE_URL) {
  if (!Number.isSafeInteger(courseId) || courseId <= 0 || !place.name.trim()
    || !['restaurant', 'cafe'].includes(place.kind)
    || !Number.isFinite(place.coordinate[0]) || Math.abs(place.coordinate[0]) > 180
    || !Number.isFinite(place.coordinate[1]) || Math.abs(place.coordinate[1]) > 90) {
    throw new Error('조회할 음식점 정보가 올바르지 않아요.');
  }
  const query = new URLSearchParams({
    name: place.name,
    kind: place.kind,
    longitude: String(place.coordinate[0]),
    latitude: String(place.coordinate[1]),
  });
  return `${apiBaseUrl.replace(/\/+$/, '')}/api/v1/courses/${courseId}/food-place-detail?${query}`;
}

export function parseCourseFoodPlaceDetail(value: unknown): FoodPlaceDetail {
  if (!record(value) || value.success !== true || !record(value.data)) throw new Error(FORMAT_ERROR);
  const data = value.data;
  if (typeof data.available !== 'boolean' || typeof data.matched !== 'boolean'
    || ![data.roadAddress, data.address, data.category, data.phone].every(nullableText)
    || !safeKakaoUrl(data.kakaoMapUrl)) throw new Error(FORMAT_ERROR);

  let walking: FoodPlaceDetail['walking'] = null;
  if (data.walking !== null) {
    if (!record(data.walking) || !nonnegativeInteger(data.walking.durationSeconds)
      || !nonnegativeInteger(data.walking.distanceMeters) || !safeKakaoUrl(data.walking.kakaoMapUrl, true)) {
      throw new Error(FORMAT_ERROR);
    }
    walking = { durationSeconds: data.walking.durationSeconds, distanceMeters: data.walking.distanceMeters,
      kakaoMapUrl: data.walking.kakaoMapUrl as string | null };
  }

  let publicTransit: FoodPlaceDetail['publicTransit'] = null;
  if (data.publicTransit !== null) {
    if (!record(data.publicTransit) || !nonnegativeInteger(data.publicTransit.durationSeconds)
      || !nonnegativeInteger(data.publicTransit.distanceMeters) || !nonnegativeInteger(data.publicTransit.transfers)
      || !(data.publicTransit.fareWon === null || nonnegativeInteger(data.publicTransit.fareWon))) {
      throw new Error(FORMAT_ERROR);
    }
    publicTransit = { durationSeconds: data.publicTransit.durationSeconds, distanceMeters: data.publicTransit.distanceMeters,
      transfers: data.publicTransit.transfers, fareWon: data.publicTransit.fareWon as number | null };
  }

  return {
    available: data.available,
    matched: data.matched,
    roadAddress: data.roadAddress as string | null,
    address: data.address as string | null,
    category: data.category as string | null,
    phone: data.phone as string | null,
    kakaoMapUrl: data.kakaoMapUrl as string,
    walking,
    publicTransit,
  };
}

export async function loadCourseFoodPlaceDetail(courseId: number,
  place: Pick<CourseFoodPlace, 'name' | 'kind' | 'coordinate'>,
  signal?: AbortSignal): Promise<FoodPlaceDetail> {
  const response = await fetch(courseFoodPlaceUrl(courseId, place), {
    signal, headers: { Accept: 'application/json' }, cache: 'no-store',
  });
  if (!response.ok) throw new Error(response.status === 404
    ? '연결된 코스를 찾을 수 없어요.' : '음식점 상세 정보를 불러오지 못했어요.');
  try {
    return parseCourseFoodPlaceDetail(await response.json());
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(FORMAT_ERROR);
    throw error;
  }
}
