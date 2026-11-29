import { useEffect, useRef } from "react";
import { Icon } from "../../../components/common/Icon";
import { Button } from "../../../components/common/Button";
import { TabBar } from "../../../components/layout";
import { EmptyState } from "../../../components/feedback";
import type { CourseFacilitiesState, CourseSpot, FoodPlaceDetailState, SpotCategory } from "../../../types/courseDetail";
import { isFoodSpot, SPOT_CATEGORIES, spotCategoryLabel } from "../../../utils/courseProfile";

import { CourseControl } from "./CourseControl";
import type { ComponentProps } from "react";
type Props = {
  control: ComponentProps<typeof CourseControl>;
  spots: readonly CourseSpot[];
  spotList?: CourseFacilitiesState;
  onRetrySpotList?: () => void;
  category: SpotCategory;
  selectedId?: string;
  restrooms: CourseFacilitiesState;
  onRetryRestrooms: () => void;
  shelters: CourseFacilitiesState;
  onRetryShelters: () => void;
  water: CourseFacilitiesState;
  onRetryWater: () => void;
  userSpots: CourseFacilitiesState;
  onRetryUserSpots: () => void;
  foodDetail?: FoodPlaceDetailState;
  onRetryFoodDetail?: () => void;
  onCategory: (category: SpotCategory) => void;
  onOpen: (spot: CourseSpot) => void;
};

const minutes = (seconds: number) => `${Math.max(1, Math.ceil(seconds / 60))}분`;
const distance = (meters: number) => meters < 1000 ? `${Math.round(meters)}m` : `${(meters / 1000).toFixed(1)}km`;

export function CourseSpots({ control, spots, spotList, onRetrySpotList, category, selectedId,
  restrooms, onRetryRestrooms, water, onRetryWater, shelters, onRetryShelters,
  userSpots, onRetryUserSpots, foodDetail = { status: 'unavailable' }, onRetryFoodDetail,
  onCategory, onOpen }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const lastAutoScrolledFoodId = useRef<string | undefined>(undefined);
  const facilityGroups = [
    { kind: "shelter", label: "쉼터", state: shelters, retry: onRetryShelters },
    { kind: "restroom", label: "화장실", state: restrooms, retry: onRetryRestrooms },
    { kind: "water", label: "음수대", state: water, retry: onRetryWater },
  ].filter(group => category === "all" || category === group.kind);
  const includesFacilities = facilityGroups.length > 0;
  const includesNearby = category === 'food';
  const includesUserSpots = category !== 'control' && !includesNearby;
  const countReady = !includesNearby && facilityGroups.every(group => group.state.status === "success")
    && (!includesUserSpots || userSpots.status === 'success');
  const selectedPlace = includesNearby ? spots.find(spot => spot.id === selectedId) : undefined;
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
    lastAutoScrolledFoodId.current = undefined;
  }, [category]);
  useEffect(() => {
    const list = listRef.current;
    const button = Array.from(list?.querySelectorAll<HTMLButtonElement>("[data-spot-id]") ?? []).find(item => item.dataset.spotId === selectedId);
    if (button && list) {
      const top = button.offsetTop < list.scrollTop ? button.offsetTop
        : button.offsetTop + button.offsetHeight > list.scrollTop + list.clientHeight
          ? button.offsetTop + button.offsetHeight - list.clientHeight : null;
      if (top !== null && (category !== "food" || lastAutoScrolledFoodId.current !== selectedId)) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        list.scrollTo({ top, behavior: category === "food" && !reduced ? "smooth" : "auto" });
      }
      if (category === "food") lastAutoScrolledFoodId.current = selectedId;
    }
  }, [selectedId, spots, category]);
  return <section className="course-spots" data-category={category} role="tabpanel" id="course-spots-panel" aria-label="스팟·통제정보">
    <TabBar variant="scrollable" aria-label="스팟 카테고리" className="course-spots__categories" value={category}
      items={SPOT_CATEGORIES.map(item => ({ ...item, controls: "course-spots-content" }))}
      onValueChange={value => onCategory(value as SpotCategory)} />
    <h2>{spotCategoryLabel(category)}{category !== "control" && countReady ? ` · ${spots.length}곳` : ""}</h2>
    {(category === "water" || (category === "all" && water.status === "success" && water.spots.length > 0)) && <p className="course-spots__notice">
      음수대는 샘터·약수터를 포함합니다. 현재 이용 가능 여부와 음용 적합 여부는 확인되지 않았어요.
    </p>}
    <div id="course-spots-content" className="course-spots__body" role="tabpanel" tabIndex={0} aria-label={spotCategoryLabel(category)}
      aria-busy={(category === "control" && control.state.status === "loading") || facilityGroups.some(group => group.state.status === "loading") || (includesUserSpots && userSpots.status === 'loading') || (includesNearby && foodDetail.status === 'loading')}>
      {includesNearby && !selectedPlace && <p className="course-spots__status" role="status">선택한 장소 정보가 여기에 표시됩니다.</p>}
      {selectedPlace && <article className="course-place-detail" aria-label={`${selectedPlace.name} 상세 정보`}>
        <span className="course-place-detail__kind">{selectedPlace.kind === 'cafe' ? '카페' : '음식점'}</span>
        <h3>{selectedPlace.name}</h3>
        <dl>
          {foodDetail.status === 'success' && foodDetail.detail.category && <div><dt>업종</dt><dd>{foodDetail.detail.category}</dd></div>}
          <div><dt>위치</dt><dd>{foodDetail.status === 'success'
            ? foodDetail.detail.roadAddress || foodDetail.detail.address || selectedPlace.coordinate.join(', ')
            : selectedPlace.coordinate.join(', ')}</dd></div>
          {foodDetail.status === 'success' && foodDetail.detail.phone && <div><dt>전화</dt><dd>{foodDetail.detail.phone}</dd></div>}
        </dl>
        {foodDetail.status === 'loading' && <p className="course-place-detail__status" role="status">상세 정보를 불러오는 중이에요.</p>}
        {foodDetail.status === 'error' && <div className="course-place-detail__status">
          <p role="alert">{foodDetail.message}</p>
          {onRetryFoodDetail && <button type="button" onClick={onRetryFoodDetail}>다시 시도</button>}
        </div>}
        {foodDetail.status === 'success' && <>
          <div className="course-place-detail__routes" aria-label="코스 시작점에서 음식점까지 이동 정보">
            {foodDetail.detail.walking && <span>도보 {minutes(foodDetail.detail.walking.durationSeconds)} · {distance(foodDetail.detail.walking.distanceMeters)}</span>}
            {foodDetail.detail.publicTransit && <span>대중교통 {minutes(foodDetail.detail.publicTransit.durationSeconds)} · 환승 {foodDetail.detail.publicTransit.transfers}회
              {foodDetail.detail.publicTransit.fareWon !== null ? ` · ${foodDetail.detail.publicTransit.fareWon.toLocaleString('ko-KR')}원` : ''}</span>}
            {!foodDetail.detail.walking && !foodDetail.detail.publicTransit && <span>이동 정보를 확인하지 못했어요.</span>}
          </div>
          <a href={foodDetail.detail.kakaoMapUrl} target="_blank" rel="noreferrer">카카오맵에서 보기 →</a>
        </>}
      </article>}
      {spotList && category !== 'control' && category !== 'food' && spotList.status === 'loading' && <p role="status">스팟을 불러오는 중이에요.</p>}
      {spotList && category !== 'control' && category !== 'food' && spotList.status === 'unavailable' && <p role="status">이 코스의 스팟 조회를 준비 중이에요.</p>}
      {spotList && category !== 'control' && category !== 'food' && spotList.status === 'error' && <div className="course-spots__status">
        <p role="alert">{spotList.message}</p><Button variant="secondary" onClick={onRetrySpotList}>스팟 다시 조회</Button>
      </div>}
      {!spotList && includesUserSpots && userSpots.status === 'loading' && <p role="status">사용자 스팟을 불러오는 중이에요.</p>}
      {!spotList && includesUserSpots && userSpots.status === 'unavailable' && <p role="status">이 코스의 사용자 스팟 조회를 준비 중이에요.</p>}
      {!spotList && includesUserSpots && userSpots.status === 'error' && <div className="course-spots__status">
        <p role="alert">{userSpots.message}</p><Button variant="secondary" onClick={onRetryUserSpots}>사용자 스팟 다시 조회</Button>
      </div>}
      {!spotList && facilityGroups.map(({ kind, label, state, retry }) => <div key={kind}>
        {state.status === "loading" && <p className="course-spots__status" role="status">주변 {label}{kind === "restroom" ? "을" : "를"} 불러오는 중이에요.</p>}
        {state.status === "error" && <div className="course-spots__status">
          <p role="alert">{state.message}</p><Button variant="secondary" onClick={retry}>{label} 다시 조회</Button>
        </div>}
        {state.status === "unavailable" && <p className="course-spots__status" role="status">이 코스의 {label} 조회를 준비 중이에요.</p>}
      </div>)}
      {category === "control" ? <CourseControl {...control} /> : category === "food" ? null : spots.length ? <div className="course-spots__list" ref={listRef}>
        {spots.map(spot => <button key={spot.id} type="button" className="course-spot-card" data-spot-id={spot.id}
          aria-label={spot.communityTarget && spot.id === selectedId ? `${spot.name} 커뮤니티 상세 보기` : `${spot.name} 지도에서 보기`}
          aria-pressed={spot.id === selectedId} onClick={() => onOpen(spot)}>
          <span><strong>{category === "all" ? `${spotCategoryLabel(spot.kind)} · ${spot.name}` : spot.name}</strong>
            {spot.communityTarget && <span>{spot.communityTarget.targetType === "USER_SPOT" ? "사용자 등록" : "공식 시설"}</span>}
            {isFoodSpot(spot) ? <>
              <span>{spot.kind === 'cafe' ? '카페' : '음식점'} · OpenStreetMap 지도 정보</span>
            </> : spot.facilityId !== undefined ? <>
              {spot.distanceMeters !== undefined && <span>경로까지 약 {Math.round(spot.distanceMeters)}m</span>}
              <span>사진 {spot.photoCount}장 · 후기 {spot.reviewCount}개</span>
            </> : spot.example ? <span>지도 표시 위치는 화면 예시입니다</span>
              : <span>사진 {spot.photoCount ?? 0}장 · 후기 {spot.reviewCount ?? 0}개</span>}
          </span><Icon name={spot.communityTarget ? "ChevronRight" : "Locate"} size={16} color="currentColor" />
        </button>)}
      </div> : countReady && <EmptyState title={includesFacilities && category !== "all"
        ? `조회된 ${spotCategoryLabel(category)}${category === "restroom" ? "이" : "가"} 없어요.` : "아직 등록된 스팟이 없어요."} description="" showIcon={false} className="course-detail-empty" />}
      {facilityGroups.some(group => group.state.status === "success" && group.state.spots.length > 0) && <p className="course-spots__distance-note">
        경로까지의 최단거리로, 도보 이동거리와는 다릅니다.
      </p>}
    </div>
  </section>;
}
