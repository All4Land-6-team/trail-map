import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/common/Button";
import { Icon } from "../../components/common/Icon";
import { BottomNavigation, TabBar, TopBar, type BottomDestination } from "../../components/layout";
import { BottomSheet } from "../../components/overlay";
import { EmptyState, Toast } from "../../components/feedback";
import { CourseRouteMap } from "../../components/map/CourseRouteMap";
import { courseDetailPath } from "../../routes/courseDetailRoutes";
import { readHashParams } from "../../hooks/useHashRoute";
import { coursePaths } from "../../routes/courseRoutes";
import { canScheduleCourse } from "../../utils/courseIdentity";
import { communityApi, type CommunityCourseDto, type CommunityReviewDto } from "../../api/community";
import { mountainApi } from "../../api/mountainApi";
import type { CommunityReview } from "../../types/community";
import { homePaths, navigateFromHome } from "../../routes/homeRoutes";
import { setCourseSaved, useSavedCourseIds } from "../../store/courseSelectionStore";
import type { CourseRequest } from "../../types/course";
import type { CourseDetailView, CourseFacilitiesState, CourseFoodPlace, CourseSpot, CourseSpotRequest, ProfileVisibility } from "../../types/courseDetail";
import { courseSpotAction, isFoodSpot, nearestProfileIndex, selectCourseSpots, toggleProfileMetric } from "../../utils/courseProfile";
import { courseProfilePlot, detailAnalysisView, detailRouteLabel, profileMatchesCourseRoute, selectCourseProfile, steepProfilePaths } from "../../utils/courseDetailAnalysis";
import { steepSlopeThreshold } from "../../utils/courseComparison";
import { useCourseAnalysis } from "./hooks/useCourseAnalysis";
import { CourseAnalysis } from "./components/CourseAnalysis";
import { CourseSpots } from "./components/CourseSpots";
import { useCourseDetail } from "./hooks/useCourseDetail";
import { useParkControl } from "./hooks/useParkControl";
import { useCourseSpotList } from "../../hooks/useCourseSpotList";
import { coursePhotoSpotDisplay } from "../../utils/coursePhotoSpotDisplay";
import { useDetailSheet } from "./hooks/useDetailSheet";
import { useCourseFoodPlace } from "./hooks/useCourseFoodPlace";
import "./course-detail.css";

export type CourseDetailPageProps = CourseRequest & {
  view?: CourseDetailView;
  hasSchedule?: boolean;
  activeDestination?: BottomDestination;
  onBack?: () => void;
  onSpotOpen?: (request: CourseSpotRequest) => void;
  onReviewsOpen?: (request: CourseRequest) => void;
  onScheduleOpen?: (request: CourseRequest) => void;
};
const DEFAULT_VIEW: CourseDetailView = { tab: "analysis", category: "all" };
const EMPTY_SPOTS: readonly CourseSpot[] = [];
const savedBagAsset = new URL("../../assets/icons/bag-selected.svg", import.meta.url).href;

export function CourseDetailPage({ mountainId, courseId, view = DEFAULT_VIEW, hasSchedule = false,
  activeDestination = "home", onBack, onSpotOpen, onReviewsOpen, onScheduleOpen }: CourseDetailPageProps) {
  const request = { mountainId, courseId };
  const returnTo = readHashParams().get("returnTo");
  const { state, toast, notify, retry } = useCourseDetail(request);
  const { rootRef, mapBottomInset, handleProps, ensureInitialHeight } = useDetailSheet();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [visibility, setVisibility] = useState<ProfileVisibility>({ elevation: true, slope: true });
  const [selection, setSelection] = useState<{ key: string; index: number; distanceKm?: number } | null>(null);
  const [communityCourse, setCommunityCourse] = useState<CommunityCourseDto | null>(null);
  const [communityReviews, setCommunityReviews] = useState<CommunityReviewDto[]>([]);
  const [osmFoodSelection, setOsmFoodSelection] = useState<{ courseKey: string; spot: CourseFoodPlace & { courseId: string } } | null>(null);
  const savedIds = useSavedCourseIds();
  const saved = savedIds.includes(courseId);
  const data = state.status === "success" ? state.data : null;
  const courseKey = `${mountainId}/${courseId}`;
  const storedFoodSpot = osmFoodSelection?.courseKey === courseKey ? osmFoodSelection.spot : null;
  const routedFoodSpot = view.foodPlace ? { ...view.foodPlace, courseId } : null;
  const osmFoodSpot = routedFoodSpot?.id === view.spotId ? routedFoodSpot
    : storedFoodSpot?.id === view.spotId ? storedFoodSpot : null;
  const foodDetail = useCourseFoodPlace(data?.course.backendCourseId, osmFoodSpot,
    view.tab === "spots" && view.category === "food" && !!osmFoodSpot);
  const control = useParkControl(data?.course.routeSource ? data.course.backendCourseId : undefined, mountainId,
    view.tab === "spots" && view.category === "control");
  const examplePhotos = import.meta.env.DEV && import.meta.env.VITE_COURSE_PHOTO_SPOTS_SOURCE === "mock"
    && mountainId === "bukhansan" && courseId === "bukhansan-baegundae";
  const spotRequest = useCourseSpotList(courseId, data?.course.backendCourseId,
    !!data && view.tab === "spots" && view.category !== "control" && view.category !== "food");
  const listState = spotRequest.state;
  const listSpots = listState.status === "success" ? listState.spots : EMPTY_SPOTS;
  const groupState = (kind: CourseSpot["kind"]): CourseFacilitiesState => listState.status === "success"
    ? { status: "success", spots: listSpots.filter(spot => spot.kind === kind && spot.communityTarget?.targetType === "FACILITY") }
    : listState;
  const restrooms = groupState("restroom");
  const water = groupState("water");
  const shelters = groupState("shelter");
  const userState: CourseFacilitiesState = examplePhotos
    ? coursePhotoSpotDisplay(listState, data?.spots ?? EMPTY_SPOTS, true)
    : listState.status === "success"
      ? { status: "success", spots: listSpots.filter(spot => spot.communityTarget?.targetType === "USER_SPOT") }
      : listState;
  const { state: analysisState, retry: retryAnalysis } = useCourseAnalysis(data?.course ?? null);
  const analysisView = useMemo(() => detailAnalysisView(data?.course ?? null, analysisState), [data, analysisState]);
  const { samples } = analysisView;
  const selectionKey = JSON.stringify([mountainId, courseId, data?.course.courseVersion, analysisView.analysis?.analysisId]);
  const threshold = steepSlopeThreshold(analysisView.analysis);
  const plot = useMemo(() => courseProfilePlot(samples, threshold), [samples, threshold]);
  const matchesRoute = profileMatchesCourseRoute(data?.course ?? null, analysisView.analysis);
  const mapLinked = !data?.course.routeSource || matchesRoute;
  const linkedSections = useMemo(() => matchesRoute && view.tab === "analysis"
    ? steepProfilePaths(samples, plot.highlightedSections) : [], [matchesRoute, view.tab, samples, plot.highlightedSections]);
  const reviewExcerpts: CommunityReview[] = communityReviews.map(review => ({
    id: String(review.reviewId), kind: "course" as const, targetId: String(review.targetId), content: review.content,
    photos: review.photoUrls, rating: review.rating ?? undefined, author: review.author, createdAt: review.createdAt,
    environment: review.environment ?? undefined,
  })).slice(0, 4);
  const reviewTotal = communityCourse?.reviewCount ?? communityReviews.length;
  const mapCourse = useMemo(() => data ? { ...data.course, routeCoordinates: analysisView.routeCoordinates } : null, [data, analysisView]);
  const courses = useMemo(() => mapCourse && mapCourse.routeCoordinates.length > 1 ? [mapCourse] : [], [mapCourse]);
  const allSpots = useMemo(() => examplePhotos
    ? [...listSpots.filter(spot => spot.kind !== "photo"),
      ...(data?.spots ?? EMPTY_SPOTS).filter(spot => spot.kind === "photo" && spot.example)]
    : listSpots, [data?.spots, examplePhotos, listSpots]);
  const spots = useMemo(() => view.category === "food" ? osmFoodSpot ? [osmFoodSpot] : EMPTY_SPOTS
    : selectCourseSpots(allSpots, view.category), [allSpots, osmFoodSpot, view.category]);
  const summitCoordinate = useMemo(() => samples.reduce<(typeof samples)[number] | null>((highest, point) =>
    point.elevationMeters !== null && (!highest || point.elevationMeters > highest.elevationMeters!) ? point : highest, null)?.coordinate, [samples]);
  const currentSelection = selection?.key === selectionKey ? selection : null;
  const profileSelection = selectCourseProfile(samples, currentSelection?.index ?? 0, plot, currentSelection !== null, currentSelection?.distanceKm);
  const activeSteepId = linkedSections.find(path => path.section === profileSelection?.activeSteepSection)?.id;
  const selectMapSection = useCallback((id: number) => {
    const path = linkedSections.find(item => item.id === id);
    if (!path) return;
    const distanceKm = (path.section.startKm + path.section.endKm) / 2;
    setSelection({ key: selectionKey, index: nearestProfileIndex(samples, distanceKm), distanceKm });
    ensureInitialHeight();
    const content = rootRef.current?.querySelector<HTMLElement>(".course-detail-sheet .af-bottom-sheet__content");
    const profile = content?.querySelector<HTMLElement>(".course-analysis__profile");
    if (content && profile) content.scrollTop += profile.getBoundingClientRect().top - content.getBoundingClientRect().top;
  }, [linkedSections, samples, selectionKey, rootRef, ensureInitialHeight]);
  const back = onBack ?? (() => navigateFromHome(coursePaths.list(mountainId, courseId)));

  useEffect(() => {
    const controller = new AbortController();
    let communityMountainId: number | null = null;
    void mountainApi.list(controller.signal).then(mountains => {
      const mountain = mountains.find(item => String(item.mountainId) === mountainId || item.externalId === mountainId)
        ?? mountains.find(item => item.name === ({ bukhansan: "북한산", dobongsan: "도봉산", gwanaksan: "관악산" } as Record<string, string>)[mountainId]);
      if (!mountain) return null;
      communityMountainId = mountain.mountainId;
      return communityApi.courses(String(mountain.mountainId), controller.signal);
    }).then(courses => {
      if (!courses) return null;
      const course = courses.find(item => `db-${item.courseId}` === courseId || String(item.courseId) === courseId || item.externalId === courseId);
      setCommunityCourse(course ?? null);
      return course && communityMountainId !== null
        ? communityApi.courseReviews(String(communityMountainId), String(course.courseId), controller.signal, 4)
        : null;
    }).then(reviews => {
      if (reviews) setCommunityReviews(reviews);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setCommunityCourse(null);
        setCommunityReviews([]);
      }
    });
    return () => controller.abort();
  }, [courseId, mountainId]);

  function changeView(next: CourseDetailView) { navigateFromHome(courseDetailPath(request, next, returnTo)); }
  function toggleMetric(key: keyof ProfileVisibility) {
    const next = toggleProfileMetric(visibility, key);
    if (next === visibility) notify("고도 또는 경사도 중 하나는 선택해 주세요.");
    else setVisibility(next);
  }
  async function save() {
    if (!data) return;
    try {
      if (await setCourseSaved(courseId, !saved, data.course)) notify(saved ? "장바구니에서 뺐어요." : "장바구니에 담았어요.");
    } catch {
      notify(saved ? "장바구니에서 빼지 못했어요. 다시 시도해 주세요." : "장바구니에 담지 못했어요. 다시 시도해 주세요.");
    }
  }
  function schedule() {
    if (!data || !canScheduleCourse(data.course)) return;
    if (onScheduleOpen) onScheduleOpen(request);
    else {
      const path = courseDetailPath(request, view);
      navigateFromHome(coursePaths.schedule(request) + (path.includes("?") ? path.slice(path.indexOf("?")) : ""));
    }
  }
  function openSpot(spot: CourseSpot) {
    const next = { ...view, spotId: spot.id };
    if (isFoodSpot(spot)) return;
    const action = courseSpotAction(spot, view.spotId);
    if (action === "focus") { changeView(next); return; }
    if (action === "unavailable") {
      notify(spot.example ? "화면 예시 스팟입니다. 커뮤니티에 등록된 스팟만 열 수 있어요." : "스팟 상세를 열 수 없어요.");
      return;
    }
    const returnPath = courseDetailPath(request, next, returnTo);
    if (onSpotOpen && spot.communityTarget) onSpotOpen({ ...request, mountainId: spot.communityTarget.mountainId,
      targetType: spot.communityTarget.targetType, spotId: spot.communityTarget.targetId, category: view.category, returnPath });
    else notify("스팟 상세를 열 수 없어요.");
  }
  function navigateTab(destination: BottomDestination) {
    navigateFromHome(homePaths[destination]);
  }

  return <main ref={rootRef} className="course-detail-page" aria-label="코스 상세 화면"
    onKeyDown={event => {
      if (event.key === "Escape" && view.tab === "spots") {
        event.preventDefault(); changeView({ ...view, tab: "analysis" });
        requestAnimationFrame(() => tabsRef.current?.querySelector<HTMLButtonElement>('[role="tab"]')?.focus());
      }
    }}>
    {data ? <>
      <div className="course-detail-page__map">
        <CourseRouteMap variant="detail" courses={courses} selected={mapCourse} mountainId={request.mountainId}
          mapBottomInset={mapBottomInset}
          center={data.course.routeCoordinates[0]}
          onSelect={() => {}} onNotify={notify} summitCoordinate={mapLinked ? summitCoordinate : null} summitLabel="최고 고도"
          dataLabel={detailRouteLabel(data.course, analysisState, analysisView)}
          profileSample={view.tab === "analysis" && mapLinked ? profileSelection?.sample : null}
          steepSections={linkedSections} activeSteepId={activeSteepId} onSteepSectionSelect={selectMapSection}
          spots={view.tab === "spots" && view.category !== "food" ? spots : undefined}
          selectedSpotId={view.category === "food" ? osmFoodSpot?.id : view.spotId}
          focusSpotId={view.category === "food" ? undefined : view.spotId} showSpotLabels={view.category !== "all"}
          osmFoodEnabled={view.tab === "spots" && view.category === "food"}
          selectedOsmFood={view.tab === "spots" && view.category === "food" ? osmFoodSpot : null}
          onOsmFoodSelect={poi => {
            const spot = { ...poi, courseId };
            setOsmFoodSelection({ courseKey, spot });
            changeView({ tab: "spots", category: "food", spotId: poi.id, foodPlace: poi });
          }}
          onSpotSelect={spotId => {
            const spot = spots.find(item => item.id === spotId);
            if (spot) openSpot(spot);
          }} />
      </div>
      <TopBar title={`${data.course.name} 상세`} showAction={false} onBack={back} className="course-detail-page__top" />
      <BottomSheet title="코스 정보" showClose={false} showDescription={false} showFooter className="course-detail-sheet"
        handleProps={handleProps} headerAction={<div ref={tabsRef} className="course-detail-sheet__tabs">
          <TabBar variant="segmented" aria-label="코스 정보" value={view.tab}
            items={[{ value: "analysis", label: "코스 상세", controls: "course-analysis-panel" }, { value: "spots", label: "스팟·통제정보", controls: "course-spots-panel" }]}
            onValueChange={tab => changeView({ ...view, tab: tab === "spots" ? "spots" : "analysis" })} />
        </div>} content={view.tab === "analysis"
          ? <CourseAnalysis data={data} analysisState={analysisState} analysisView={analysisView} onRetryAnalysis={retryAnalysis}
            reviews={reviewExcerpts} reviewTotal={reviewTotal} visibility={visibility} plot={plot} selection={profileSelection} mapLinked={mapLinked}
            onSelect={index => setSelection({ key: selectionKey, index })} onToggle={toggleMetric} onReviewsOpen={onReviewsOpen ? () => onReviewsOpen(request) : undefined} />
          : <CourseSpots control={control} spots={spots} category={view.category}
            selectedId={view.category === "food" ? osmFoodSpot?.id : view.spotId}
            foodDetail={foodDetail.state} onRetryFoodDetail={foodDetail.retry}
            spotList={listState} onRetrySpotList={spotRequest.retry}
            userSpots={userState} onRetryUserSpots={spotRequest.retry}
            restrooms={restrooms} onRetryRestrooms={spotRequest.retry}
            water={water} onRetryWater={spotRequest.retry}
            shelters={shelters} onRetryShelters={spotRequest.retry}
            onCategory={category => changeView({ tab: "spots", category })} onOpen={openSpot} />}
        footer={<div className="course-detail-actions">
          <Button variant="secondary" aria-pressed={saved} onClick={save}
            leadingIcon={saved ? <img src={savedBagAsset} alt="" /> : <Icon name="Bag" size={17} color="currentColor" />}>{saved ? "장바구니 담김" : "장바구니 담기"}</Button>
          <Button disabled={!canScheduleCourse(data.course)} onClick={schedule}>{hasSchedule ? "일정 변경 →" : "일정 등록 →"}</Button>
        </div>} />
    </> : <div className="course-detail-page__status">
      <TopBar title="코스 상세" showAction={false} onBack={back} className="course-detail-page__top" />
      {state.status === "loading" ? <p role="status">코스 정보를 불러오는 중이에요.</p> : <>
        <EmptyState title={state.status === "missing" ? "코스 정보를 찾을 수 없어요." : "코스를 불러오지 못했어요."}
          description={state.status === "missing" ? "코스 목록에서 다시 선택해 주세요." : "잠시 후 다시 시도해 주세요."} showIcon={false} />
        <Button onClick={state.status === "missing" ? back : retry}>{state.status === "missing" ? "코스 목록으로" : "다시 시도"}</Button>
      </>}
    </div>}
    <BottomNavigation active={activeDestination} onNavigate={navigateTab} className="course-detail-page__nav" />
    {toast && <Toast key={toast.id} message={toast.message} className="course-detail-page__toast" />}
  </main>;
}
