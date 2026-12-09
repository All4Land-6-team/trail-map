import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import type { PlanHike, PlannedHike } from './types/hiking'
import { HomePage } from './pages/HomePage/HomePage'
import { CourseFlow } from './pages/CourseDetailPage/CourseFlow'
import { readCourseRoute } from './routes/courseRoutes'
import { hikePaths, navigateTab as navigateFromBottom } from './pages/hikeRoutes'
import { internalReturnPath } from './routes/communityRoutes'
import { saveSchedule, useHikeSchedules } from './store/hikeScheduleStore'
import { hikeTargetIds, useCompletedHikes, useHikeSession } from './store/hikeSessionStore'
import { navigate, routePath, useHashRoute } from './hooks/useHashRoute'
import { HikeActivePage } from './pages/HikeActivePage/HikeActivePage'
import { HikeCalendarPage } from './pages/HikeCalendarPage/HikeCalendarPage'
import { HikeCompletePage } from './pages/HikeCompletePage/HikeCompletePage'
import { HikeDescentPage } from './pages/HikeDescentPage/HikeDescentPage'
import { HikeDetailPage } from './pages/HikeDetailPage/HikeDetailPage'
import { HikeRecordPage } from './pages/HikeRecordPage/HikeRecordPage'
import { HikeTodayPage } from './pages/HikeTodayPage/HikeTodayPage'
import { AuthPage } from './pages/AuthPage/AuthPage'
import { fetchCurrentUser } from './api/auth'
import { AppRouteLoading } from './components/common/AppRouteLoading'
import { updateAuthUser, useAuthSession } from './store/authStore'
import { clearSavedCourses, syncSavedCoursesFromServer } from './store/courseSelectionStore'

const CartPage = lazy(() => import('./pages/CartPage/CartPage').then(({ CartPage: Page }) => ({ default: Page })))
const CommunityPage = lazy(() => import('./pages/CommunityPage/CommunityPage').then(({ CommunityPage: Page }) => ({ default: Page })))
const HikingStatusPage = lazy(() => import('./pages/HikePage/HikePage').then(({ HikePage: Page }) => ({ default: Page })))

// 개발 서버에서만 ?preview=hike-status로 FLOW-06 일정 시트와 상태 화면을 확인한다.
const HikeStatusPreviewPage = import.meta.env.DEV
  ? lazy(() => import('./pages/HikeStatusPreviewPage/HikeStatusPreviewPage').then((module) => ({ default: module.HikeStatusPreviewPage })))
  : null

const FacilityPreviewPage = import.meta.env.DEV
  ? lazy(() => import('./pages/FacilityPreviewPage/FacilityPreviewPage').then((module) => ({ default: module.FacilityPreviewPage })))
  : null

// Figma 화면 설계의 주소(#hikes/...)를 그대로 쓴다.
const hikeRoutes: Record<string, ComponentType> = {
  'hikes/calendar': HikeCalendarPage,
  'hikes/detail': HikeDetailPage,
  'hikes/record': HikeRecordPage,
  'hikes/today': HikeTodayPage,
  'hikes/active': HikeActivePage,
  'hikes/downhill': HikeDescentPage,
}

function AuthenticatedApp({ route }: { route: string }) {
  const schedules = useHikeSchedules()
  const plannedHikes: PlannedHike[] = schedules.map(schedule => ({ date: schedule.date, time: schedule.startTime,
    courseId: schedule.courseId, mountain: schedule.mountainName, courseName: schedule.courseName }))
  const completedHikes = useCompletedHikes()
  const hikeSession = useHikeSession()

  const planHike: PlanHike = async (plannedHike, { replaceExisting }) => {
    const saved = await saveSchedule({ date: plannedHike.date, startTime: plannedHike.time, courseId: plannedHike.courseId,
      mountainName: plannedHike.mountain, courseName: plannedHike.courseName,
      distanceKm: plannedHike.distanceKm ?? 0 }, { replaceExisting })
    navigate(hikePaths.calendar(saved.date))
  }

  const path = routePath(route)
  if (path === 'community') {
    const query = new URLSearchParams(route.split('?')[1] ?? '')
    const fromHikeComplete = query.get('from') === 'hikes/complete'
    const returnTo = internalReturnPath(query.get('returnTo'), fromHikeComplete ? 'hikes/complete' : '')
    const entry = query.get('screen')
    const initialScreen = entry === 'spotDetail' || entry === 'courseReviewList' || entry === 'map' || entry === 'spotPicker' || entry === 'newSpot' || entry === 'review' ? entry : fromHikeComplete ? 'review' : 'mountainSelect'
    return <Suspense fallback={<AppRouteLoading label="커뮤니티 화면을 불러오는 중이에요" />}>
      <CommunityPage key={route} initialScreen={initialScreen} initialMountainId={query.get('mountain') ?? (fromHikeComplete ? completedHikes[0]?.mountainId : undefined)}
        initialSpotId={query.get('spot') ?? undefined}
        initialSpotTargetType={query.get('targetType') === 'USER_SPOT' ? 'USER_SPOT'
          : query.get('targetType') === 'FACILITY' ? 'FACILITY' : undefined}
        initialCourseId={query.get('course') ?? undefined}
        initialHikeRecordId={/^\d+$/.test(query.get('hikeRecord') ?? '') ? query.get('hikeRecord')! : undefined}
        initialHikeMountainName={query.get('mountainName') ?? undefined}
        initialHikeCourseName={query.get('courseName') ?? undefined}
        initialReviewKind={query.get('review') === 'mountain' || query.get('review') === 'course' || query.get('review') === 'spot'
          ? query.get('review') as 'mountain' | 'course' | 'spot' : undefined}
        spotRegistrationMode={query.get('mode') === 'active' ? 'active' : 'postHike'}
        originTab={returnTo.startsWith('hikes/active') || returnTo.startsWith('hikes/today') ? 'home'
          : returnTo.startsWith('hikes/') ? 'myHikes' : undefined}
        activeHike={query.get('mode') === 'active' && hikeSession && hikeSession.phase !== 'complete' ? {
          hikeRecordId: hikeSession.hikeRecordId, courseId: hikeTargetIds(hikeSession).courseId,
          currentPosition: hikeSession.currentPosition, startedAt: hikeSession.startedAt,
        } : undefined}
        onSpotRegistered={(entry === 'newSpot' || (entry === 'spotPicker' && query.get('mode') === 'active')) && returnTo.startsWith('hikes/') ? () => { window.location.hash = returnTo } : undefined}
        onExit={() => { window.location.hash = returnTo }} onNavigateOutside={navigateFromBottom} />
    </Suspense>
  }

  if (path === 'cart' || path.startsWith('cart/')) {
    return <Suspense fallback={<AppRouteLoading label="화면을 불러오는 중이에요" />}>
      <CartPage
        route={`#${route}`}
        plannedHikes={plannedHikes}
        onPlanHike={planHike}
        onNavigateOutsideCart={navigateFromBottom}
      />
    </Suspense>
  }

  if (path === 'myHikes') return <HikeCalendarPage />
  if (path.startsWith('hike/')) {
    return <Suspense fallback={<AppRouteLoading label="등산 화면을 불러오는 중이에요" />}>
      <HikingStatusPage
        key={route}
        route={`#${route}`}
        plannedHikes={plannedHikes}
        onNavigate={navigateFromBottom}
        onBack={() => { window.location.hash = 'hikes/calendar' }}
        onFinish={() => { window.location.hash = 'hikes/calendar' }}
      />
    </Suspense>
  }
  // 등산 완료 화면이 후기 유형 선택 창을 띄우고 커뮤니티 작성 화면으로 직접 이동한다.
  if (path === 'hikes/complete') return <HikeCompletePage />
  const HikeRoutePage = hikeRoutes[path]
  // 주소의 ?값이 바뀌어도 화면을 새로 그리도록 전체 주소를 key로 쓴다.
  if (HikeRoutePage) return <HikeRoutePage key={route} />
  const courseRoute = readCourseRoute(route)
  if (courseRoute) return <CourseFlow route={route} />
  const preview = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null
  const schedule = preview?.get('preview') === 'home' ? preview.get('schedule') : null
  return <HomePage previewSchedule={schedule === 'none' || schedule === 'active' ? schedule : undefined} />
}

function App() {
  const route = useHashRoute()
  const session = useAuthSession()
  const accessToken = session?.accessToken
  const [verifiedAccessToken, setVerifiedAccessToken] = useState<string | null>(null)

  useEffect(() => {
    if (!accessToken) return
    let cancelled = false
    fetchCurrentUser()
      .then(user => { if (!cancelled) updateAuthUser(user) })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setVerifiedAccessToken(accessToken) })
    return () => { cancelled = true }
  }, [accessToken])

  // 등산 담기: 로그인 확인이 끝나면 계정에 담은 코스를 불러오고, 로그아웃하면 비운다.
  const verified = Boolean(accessToken) && verifiedAccessToken === accessToken
  useEffect(() => {
    if (!accessToken) { clearSavedCourses(); return }
    if (verified) void syncSavedCoursesFromServer().catch(() => undefined)
  }, [accessToken, verified])

  if (HikeStatusPreviewPage && new URLSearchParams(window.location.search).get('preview') === 'hike-status') {
    return <Suspense fallback={null}><HikeStatusPreviewPage /></Suspense>
  }

  if (FacilityPreviewPage && new URLSearchParams(window.location.search).get('preview') === 'facilities') {
    return <Suspense fallback={<AppRouteLoading label="시설 검토 화면을 불러오는 중이에요" />}><FacilityPreviewPage /></Suspense>
  }

  const path = routePath(route)
  if (session && verifiedAccessToken !== session.accessToken) {
    return <AppRouteLoading label="로그인 정보를 확인하는 중이에요" />
  }
  if (!session) return <AuthPage key={path} mode={path === 'signup' ? 'signup' : 'login'} />
  if (path === 'login' || path === 'signup') return <HomePage />
  return <AuthenticatedApp route={route} />
}

export default App
