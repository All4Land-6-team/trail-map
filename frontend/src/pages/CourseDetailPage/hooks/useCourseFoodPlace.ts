import { useEffect, useState } from 'react';
import { loadCourseFoodPlaceDetail } from '../../../api/courseFoodPlace';
import type { CourseFoodPlace, FoodPlaceDetailState } from '../../../types/courseDetail';

export function useCourseFoodPlace(courseId: number | undefined, place: CourseFoodPlace | null, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; state: FoodPlaceDetailState } | null>(null);
  const name = place?.name;
  const kind = place?.kind;
  const longitude = place?.coordinate[0];
  const latitude = place?.coordinate[1];
  const requestKey = enabled && courseId && name && kind && longitude !== undefined && latitude !== undefined
    ? [courseId, name, kind, longitude, latitude, attempt].join(':') : null;

  useEffect(() => {
    if (!requestKey || !courseId || !name || !kind || longitude === undefined || latitude === undefined) return;
    const controller = new AbortController();
    void loadCourseFoodPlaceDetail(courseId, { name, kind, coordinate: [longitude, latitude] }, controller.signal)
      .then(detail => setResult({ key: requestKey, state: { status: 'success', detail } }))
      .catch(error => {
        if (!controller.signal.aborted) setResult({ key: requestKey, state: { status: 'error', message: error instanceof Error
          ? error.message : '음식점 상세 정보를 불러오지 못했어요.' } });
      });
    return () => controller.abort();
  }, [courseId, kind, latitude, longitude, name, requestKey]);

  const state: FoodPlaceDetailState = requestKey === null ? { status: 'unavailable' }
    : result?.key === requestKey ? result.state : { status: 'loading' };

  return { state, retry: () => setAttempt(value => value + 1) };
}
