import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/common/Button'
import { Icon } from '../../components/common/Icon'
import { Chip } from '../../components/common/Chip'
import { BottomNavigation, TopBar, type BottomDestination } from '../../components/layout'
import { BottomSheet, ConfirmDialog, ModalLayer } from '../../components/overlay'
import { EmptyState, Toast } from '../../components/feedback'
import { CommunityApiError, communityApi, fromSpotType, toSpotType, type CommunityCourseDto, type CommunityEligibilityDto, type CommunityMapSpotDto, type CommunityMountainReviewSummaryDto, type CommunityPhotoDto, type CommunityPhotoPreviewDto, type CommunityReviewDto, type CommunitySpotDto } from '../../api/community'
import { mountainApi, type MountainDto } from '../../api/mountainApi'
import type { CommunityReview, CommunityCourseReviewTarget, CommunitySpotTargetType, Coordinate, ReviewDraft, ReviewKind, SpotType } from '../../types/community'
import type { CompletedHike } from '../../store/hikeSessionStore'
import type { CommunitySpot, SpotVote } from '../../types/community'
import { isSpotHidden } from '../../utils/community'
import { communityCourseColor } from '../../constants/community'
import { DEV_COURSE_IDS } from '../../constants/hikeCourseIds'
import { SOUTH_KOREA_MAINLAND_CENTER } from '../../constants/map'
import { CommunityMap, type CommunityMapBounds, type CommunityMapMarker } from './components/CommunityMap'
import { bufferMapBounds, coversMapBounds, nearestCoordinate } from './components/communityMapBounds'
import { CommunityPhotoAlbum, CommunityPhotoReview, CommunityPhotoStrip, type CommunityGalleryPhoto } from './components/SpotPhotoGallery'
import { ReviewCarousel } from '../../components/review/ReviewCarousel'
import { ReviewEnvironmentBadge } from '../../components/review/ReviewEnvironmentBadge'
import { ReviewRating } from '../../components/review/ReviewRating'
import { ReviewForm } from './components/ReviewForm'
import { SpotRegistration, type SpotRegistrationCourse } from './components/SpotRegistration'
import { SpotTypeDropdown } from './components/SpotTypeDropdown'
import { useCommunitySheet } from './hooks/useCommunitySheet'
import './community.css'

export type CommunityScreen = 'mountainSelect' | 'map' | 'mountainDetail' | 'spotDetail' | 'courseDetail' | 'mountainReviewList' | 'spotReviewList' | 'courseReviewList' | 'review' | 'spotPicker' | 'newSpot' | 'photoAlbum' | 'photoReview'
type MapCategory = 'all' | ReviewKind
type PendingSpotRegistration = {
  name: string
  type: SpotType
  coordinate: Coordinate
  distinct: boolean
  clientRequestId: string
}
type RegistrationError = { title: string; body: string; retry?: () => void; dismiss?: () => void }

export type CommunityPageProps = {
  initialScreen?: CommunityScreen
  initialMountainId?: string
  initialSpotTargetType?: CommunitySpotTargetType
  initialSpotId?: string
  initialCourseId?: string
  initialHikeRecordId?: string
  initialHikeMountainName?: string
  initialHikeCourseName?: string
  /** 다른 화면(등산 기록 상세 REC-03)에서 고른 후기 종류. 산 정보를 불러온 뒤 그 후기 작성 흐름을 연다. */
  initialReviewKind?: ReviewKind
  spotRegistrationMode?: 'active' | 'postHike'
  originTab?: BottomDestination
  activeHike?: { hikeRecordId?: number; courseId: string; currentPosition?: Coordinate; startedAt: string }
  onSpotRegistered?: () => void
  readOnly?: boolean
  onExit?: () => void
  onNavigateOutside?: (destination: BottomDestination) => void
}

const reviewRuleMessage = '산행 완료 후 24시간 이내에만 후기 작성 가능'
const MOUNTAIN_SELECT_CENTER: Coordinate = SOUTH_KOREA_MAINLAND_CENTER
const MOUNTAIN_SELECT_ZOOM = 6.1
const MOUNTAIN_SELECT_FOCUS_ZOOM = 9.5
const MAIN_MAP_ZOOM = 14
const CATEGORY_MAP_ZOOM: Record<MapCategory, number> = { all: 12.5, mountain: MAIN_MAP_ZOOM, spot: 14.5, course: 11.99 }
const MOUNTAIN_DETAIL_ZOOM = CATEGORY_MAP_ZOOM.mountain
const MAP_SPOT_CACHE_MS = 5 * 60_000
type CommunityMountain = { id: string; externalId?: string; name: string; position: Coordinate }

const legacyMountainNames: Record<string, string> = {
  bukhansan: '북한산', dobongsan: '도봉산', gwanaksan: '관악산', seoraksan: '설악산', jirisan: '지리산',
}

function courseCenter(course: CommunityCourseReviewTarget): Coordinate {
  return course.coordinates[Math.floor(course.coordinates.length / 2)] ?? MOUNTAIN_SELECT_CENTER
}

function blankDraft(kind: ReviewKind, targetId: string): ReviewDraft {
  return { kind, targetId, content: '', photos: [], rating: 0 }
}

function toMountain(mountain: MountainDto): CommunityMountain {
  return { id: String(mountain.mountainId), externalId: mountain.externalId ?? undefined,
    name: mountain.name, position: [mountain.longitude, mountain.latitude] }
}

function toCourse(course: CommunityCourseDto): CommunityCourseReviewTarget {
  return { id: String(course.courseId), externalId: course.externalId ?? undefined, mountainId: String(course.mountainId),
    name: course.name, coordinates: course.coordinates.map(point => [point.longitude, point.latitude]),
    distanceKm: Number(course.distanceKm.toFixed(1)), averageRating: course.averageRating ?? undefined,
    baselinePhotos: course.photoCount, baselineReviews: course.reviewCount,
    representativePhotoUrl: course.representativePhotoUrl ?? undefined, seedQuote: '' }
}

function findCommunityCourse(courses: readonly CommunityCourseReviewTarget[], courseId?: string) {
  if (!courseId) return undefined
  const dbCourseId = DEV_COURSE_IDS[courseId]
  return courses.find(course => course.id === courseId || course.externalId === courseId
    || (dbCourseId !== undefined && course.id === String(dbCourseId)))
}

function toEligibleHikes(eligibility: CommunityEligibilityDto, courses: readonly CommunityCourseReviewTarget[], mountainId: string): CompletedHike[] {
  return [...eligibility.hikes]
    .sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt))
    .map(hike => ({
      id: String(hike.hikeRecordId), courseId: String(hike.courseId), mountainId,
      courseName: hike.courseName, distanceKm: courses.find(course => course.id === String(hike.courseId))?.distanceKm ?? 0,
      finishedAt: hike.endedAt,
    }))
}

function withActiveSpotHike(hikes: CompletedHike[], activeHike: CommunityPageProps['activeHike'],
  courses: readonly CommunityCourseReviewTarget[], mountainId: string, fixedHikeId?: string): CompletedHike[] {
  if (!activeHike?.hikeRecordId || fixedHikeId) return hikes
  const course = findCommunityCourse(courses, activeHike.courseId)
  if (!course || course.mountainId !== mountainId) return hikes
  const active: CompletedHike = { id: String(activeHike.hikeRecordId), courseId: course.id, mountainId,
    courseName: course.name, distanceKm: course.distanceKm, finishedAt: activeHike.startedAt }
  return [active, ...hikes.filter(hike => hike.id !== active.id)]
}

function toSpot(spot: CommunitySpotDto): CommunitySpot {
  return { id: `${spot.targetType}:${spot.targetId}`, targetId: String(spot.targetId), targetType: spot.targetType, name: spot.name, type: fromSpotType(spot.type),
    coordinate: [spot.longitude, spot.latitude], mountainId: String(spot.mountainId), baselinePhotos: spot.photoCount,
    baselineReviews: spot.reviewCount, photos: spot.representativePhotoUrl ? [spot.representativePhotoUrl] : [] }
}

function toMapSpot(spot: CommunityMapSpotDto): CommunitySpot {
  return { id: `${spot.targetType}:${spot.targetId}`, targetId: String(spot.targetId), targetType: spot.targetType,
    name: spot.name, type: fromSpotType(spot.type), coordinate: [spot.longitude, spot.latitude],
    mountainId: String(spot.mountainId), baselinePhotos: 0, baselineReviews: 0, photos: [] }
}

function toReview(review: CommunityReviewDto): CommunityReview {
  return { id: String(review.reviewId), kind: review.kind.toLowerCase() as ReviewKind, targetId: String(review.targetId),
    content: review.content, photos: review.photoUrls, rating: review.rating ?? undefined,
    author: review.author, createdAt: review.createdAt, environment: review.environment ?? undefined }
}

function toGalleryPhoto(photo: CommunityPhotoPreviewDto, kind: ReviewKind): CommunityGalleryPhoto {
  return { id: `photo:${photo.photoId}`, src: photo.url, source: kind === 'spot' ? 'spot' : 'review' }
}

function toDetailedGalleryPhoto(photo: CommunityPhotoDto): CommunityGalleryPhoto {
  return { id: `photo:${photo.photoId}`, src: photo.url, author: photo.author,
    exampleText: photo.reviewContent ?? undefined, exampleRating: photo.reviewRating ?? undefined,
    exampleDate: new Date(photo.createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }),
    environment: photo.environment ?? undefined, source: photo.reviewContent == null ? 'spot' : 'review' }
}

function fetchPhotos(kind: ReviewKind, mountainId: string, spotTargetType: CommunitySpotTargetType | undefined, spotTargetId: string | undefined, courseId: string, signal: AbortSignal, offset: number) {
  if (kind === 'mountain') return communityApi.mountainPhotos(mountainId, signal, 11, offset)
  if (kind === 'course') return communityApi.coursePhotos(mountainId, courseId, signal, 11, offset)
  if (!spotTargetType || !spotTargetId) throw new Error('스팟 정보를 찾지 못했습니다.')
  return communityApi.spotPhotos(mountainId, spotTargetType, spotTargetId, signal, 11, offset)
}

function toVote(spot: Pick<CommunitySpotDto, 'yesVotes' | 'noVotes' | 'viewerVote'>): SpotVote {
  return { yes: spot.yesVotes, no: spot.noVotes, viewer: normalizeVote(spot.viewerVote) }
}

function normalizeVote(vote: 'YES' | 'NO' | null): SpotVote['viewer'] {
  return vote ? vote.toLowerCase() as SpotVote['viewer'] : null
}

function ExpandableReviewText({ content }: { content: string }) {
  const [expanded, setExpanded] = useState(false)
  const [canExpand, setCanExpand] = useState(false)
  const paragraphRef = useRef<HTMLParagraphElement>(null)
  const paragraphId = useId()

  useLayoutEffect(() => {
    const paragraph = paragraphRef.current
    if (!paragraph) return
    const measure = () => {
      const lineHeight = Number.parseFloat(window.getComputedStyle(paragraph).lineHeight)
      setCanExpand(paragraph.scrollHeight > lineHeight * 3 + 1)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(paragraph)
    measure()
    return () => observer.disconnect()
  }, [content])

  return <>
    <p ref={paragraphRef} id={paragraphId} className={`community-quote__body${expanded ? ' community-quote__body--expanded' : ''}`}>{content}
      {expanded && canExpand && <button type="button" className="community-quote__expand" aria-expanded="true" aria-controls={paragraphId}
        onClick={() => setExpanded(false)}>접기</button>}
    </p>
    {!expanded && canExpand && <button type="button" className="community-quote__expand" aria-expanded="false" aria-controls={paragraphId}
      onClick={() => setExpanded(true)}>...더보기</button>}
  </>
}

function ReviewQuotes({ reviews, scrollable = false, limit, showRating = false, photos, onPhotoOpen }: {
  reviews: readonly CommunityReview[]
  scrollable?: boolean
  limit?: number
  showRating?: boolean
  photos?: readonly CommunityGalleryPhoto[]
  onPhotoOpen?: (id: string) => void
}) {
  if (reviews.length === 0) return <EmptyState showIcon={false} title="아직 등록된 후기가 없어요." description="" className="community-empty" />
  const shownReviews = reviews.slice(0, limit)
  const thumbnail = (reviewPhotos: readonly CommunityGalleryPhoto[], label: string) => {
    const photo = reviewPhotos[0]
    return photo?.src && onPhotoOpen
      ? <button type="button" className="community-quote__photo" aria-label={`${label} 사진 ${reviewPhotos.length}장 보기`} onClick={() => onPhotoOpen(photo.id)}>
        <img src={photo.src} alt="" loading="lazy" />
        {reviewPhotos.length > 1 && <span className="community-quote__photo-count" aria-hidden="true">+{reviewPhotos.length}</span>}
      </button> : null
  }
  return <div className={`community-quote-list${scrollable ? ' community-quote-list--scrollable' : ''}`} role={scrollable ? 'region' : undefined}
    aria-label={scrollable ? '산 후기 목록' : undefined} tabIndex={scrollable ? 0 : undefined}>
    {shownReviews.map(review => <div key={review.id} className="community-quote"><div className="community-quote__row">
      {thumbnail(photos?.filter(photo => photo.review?.id === review.id) ?? [], '내 후기')}
      <div className="community-quote__text"><div className="community-quote__record-row">
        <time dateTime={review.createdAt}>{new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' }).format(new Date(review.createdAt))}</time>
        <span className="community-quote__weather"><ReviewEnvironmentBadge environment={review.environment} compact /></span></div>
        <div className="community-quote__author-row"><span className="community-quote__author">{review.author ?? '나'}</span>
          {showRating && review.rating != null && <span className="community-quote__rating"><ReviewRating value={review.rating} /></span>}</div>
        <ExpandableReviewText content={review.content} />
        </div>
    </div></div>)}
  </div>
}

function EmptyReviewPreview({ mountainName, kind, message }: { mountainName: string; kind: 'spot' | 'course'; message?: string }) {
  return <div className="af-review-preview community-empty-preview" role="status">
    <span className="af-review-preview__icon" aria-hidden="true"><Icon name={kind === 'spot' ? 'Photo' : 'Pin'} size={24} color="currentColor" /></span>
    <span className="af-review-preview__copy"><span className="af-review-preview__mountain">{mountainName}</span>
      <span className="af-review-preview__rating">{message ?? (kind === 'spot' ? '표시할 스팟이 없어요' : '표시할 코스가 없어요')}</span></span>
  </div>
}

function CommunityRowsSkeleton({ count = 3 }: { count?: number }) {
  return <div className="community-rows-skeleton" role="status" aria-label="목록을 불러오는 중">
    {Array.from({ length: count }, (_, index) => <div key={index} className="community-rows-skeleton__row" aria-hidden="true">
      <span className="community-rows-skeleton__photo" /><span className="community-rows-skeleton__copy"><span /><span /></span>
    </div>)}
  </div>
}

function CommunityPhotoSkeleton() {
  return <div className="community-photo-skeleton" role="status" aria-label="사진을 불러오는 중">
    <span className="community-photo-skeleton__heading" aria-hidden="true" />
    <div className="community-photo-skeleton__strip" aria-hidden="true"><span /><span /></div>
  </div>
}

function CommunityReviewSkeleton({ count = 3 }: { count?: number }) {
  return <div className="community-review-skeleton" role="status" aria-label="후기 목록을 불러오는 중">
    {Array.from({ length: count }, (_, index) => <div key={index} className="community-review-skeleton__card" aria-hidden="true">
      <span className="community-review-skeleton__photo" />
      <span className="community-review-skeleton__copy"><span /><span /><span /></span>
    </div>)}
  </div>
}

function ReviewEligibilityInfo() {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false) }
    const closeOutsideClick = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('click', closeOutsideClick)
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('click', closeOutsideClick) }
  }, [open])
  return <span ref={rootRef} className="community-review-info" data-open={open}>
    <button type="button" className="community-review-info__button" aria-label="후기 작성 조건" aria-expanded={open}
      aria-describedby="community-review-rule" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={() => setOpen(true)}
      onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); event.currentTarget.blur() } }}>
      <span aria-hidden="true">!</span>
    </button>
    <span id="community-review-rule" role="tooltip" className="community-review-info__tooltip">{reviewRuleMessage}</span>
  </span>
}

export function CommunityPage({ initialScreen = 'mountainSelect', initialMountainId, initialSpotId, initialSpotTargetType, initialCourseId, initialHikeRecordId,
  initialHikeMountainName, initialHikeCourseName, initialReviewKind,
  spotRegistrationMode = 'postHike', originTab, activeHike, onSpotRegistered, readOnly = false, onExit, onNavigateOutside }: CommunityPageProps) {
  const [screens, setScreens] = useState<CommunityScreen[]>([initialScreen])
  const screen = screens.at(-1)!
  const isDetail = screen === 'mountainDetail' || screen === 'spotDetail' || screen === 'courseDetail'
  const [mountains, setMountains] = useState<CommunityMountain[]>([])
  const [courses, setCourses] = useState<CommunityCourseReviewTarget[]>([])
  const [communityLoading, setCommunityLoading] = useState(false)
  const [spots, setSpots] = useState<CommunitySpot[]>([])
  const [mapSpots, setMapSpots] = useState<CommunitySpot[]>([])
  const [registrationSpotPage, setRegistrationSpotPage] = useState<{ key: string; spots: CommunitySpot[] }>({ key: '', spots: [] })
  const courseOptionsAnimated = useRef(false)
  useEffect(() => {
    if (screen !== 'newSpot' && screen !== 'spotPicker') courseOptionsAnimated.current = false
  }, [screen])
  const [listedSpots, setListedSpots] = useState<CommunitySpot[]>([])
  const [spotListCursor, setSpotListCursor] = useState<string | null>(null)
  const [spotListHasNext, setSpotListHasNext] = useState(false)
  const [spotListLoading, setSpotListLoading] = useState(false)
  const [spotListError, setSpotListError] = useState(false)
  const [spotListFirstRetry, setSpotListFirstRetry] = useState(0)
  const [spotListNextRetry, setSpotListNextRetry] = useState(0)
  const spotListBusy = useRef(false)
  const spotListEnd = useRef<HTMLDivElement>(null)
  const shownSpotListKey = useRef('')
  const [reviewList, setReviewList] = useState<{ key: string; items: CommunityReview[]; hasNext: boolean; loading: boolean; error: boolean }>({ key: '', items: [], hasNext: false, loading: false, error: false })
  const [reviewListRetry, setReviewListRetry] = useState(0)
  const reviewListBusy = useRef(false)
  const reviewListEnd = useRef<HTMLDivElement>(null)
  const [photoPage, setPhotoPage] = useState<{ key: string; items: CommunityGalleryPhoto[]; hasNext: boolean; loading: boolean; error: boolean }>({ key: '', items: [], hasNext: false, loading: false, error: false })
  const [photoPageRetry, setPhotoPageRetry] = useState(0)
  const [photoDetail, setPhotoDetail] = useState<{ id: string; photo: CommunityGalleryPhoto | null; error: boolean } | null>(null)
  const [delayedPhotoDetailId, setDelayedPhotoDetailId] = useState('')
  const [photoDetailRetry, setPhotoDetailRetry] = useState(0)
  const [spotDetailRetry, setSpotDetailRetry] = useState(0)
  const [spotDetailFailure, setSpotDetailFailure] = useState('')
  const photoPageBusy = useRef(false)
  const photoAlbumEnd = useRef<HTMLDivElement>(null)
  const photoStripEnd = useRef<HTMLButtonElement>(null)
  const [mapBounds, setMapBounds] = useState<CommunityMapBounds | null>(null)
  const mapSpotCache = useRef(new Map<string, { bounds: CommunityMapBounds; spots: CommunityMapSpotDto[]; fetchedAt: number }>())
  const shownMapSpotKey = useRef('')
  const [reviews, setReviews] = useState<CommunityReview[]>([])
  const [pendingEnvironment, setPendingEnvironment] = useState<{
    kind: ReviewKind; reviewId: number; mountainId: string; targetId: string; targetType?: CommunitySpotTargetType
  } | null>(null)
  const [mountainSummary, setMountainSummary] = useState<CommunityMountainReviewSummaryDto | null>(null)
  const [votes, setVotes] = useState<Record<string, SpotVote>>({})
  useEffect(() => {
    if (!pendingEnvironment) return
    const { kind, reviewId, mountainId: reviewMountainId, targetId, targetType } = pendingEnvironment
    const controller = new AbortController()
    const refresh = async () => {
      try {
        const results = kind === 'mountain' ? await communityApi.mountainReviews(reviewMountainId, controller.signal, 20)
          : kind === 'course' ? await communityApi.courseReviews(reviewMountainId, targetId, controller.signal, 20)
            : await communityApi.spotReviews(reviewMountainId, targetType!, targetId, controller.signal, 20)
        const environment = results.find(review => review.reviewId === reviewId)?.environment
        if (controller.signal.aborted || !environment) return
        setReviews(current => current.map(review => review.id === String(reviewId) ? { ...review, environment } : review))
        setReviewList(current => ({ ...current, items: current.items.map(review => review.id === String(reviewId)
          ? { ...review, environment } : review) }))
        if (environment.weatherStatus !== 'PENDING') setPendingEnvironment(null)
      } catch { /* The badge shows its fallback after the wait; keep the rest of the detail visible. */ }
    }
    const first = window.setTimeout(() => void refresh(), 4_000)
    const last = window.setTimeout(() => void refresh(), 8_000)
    return () => { controller.abort(); window.clearTimeout(first); window.clearTimeout(last) }
  }, [pendingEnvironment])
  const [eligibleCourses, setEligibleCourses] = useState<CompletedHike[]>([])
  const [reviewEligibleCourses, setReviewEligibleCourses] = useState<CompletedHike[]>([])
  const [spotHikesLookup, setSpotHikesLookup] = useState<{ mountainId: string; status: 'loaded' | 'error' } | null>(null)
  const [spotHikeId, setSpotHikeId] = useState('')
  const [mountainId, setMountainId] = useState('')
  const [mountainFocus, setMountainFocus] = useState<{ coordinate: Coordinate; request: number; zoom: number; resetZoom: boolean } | null>(null)
  const [mapCategory, setMapCategory] = useState<MapCategory>('all')
  const [mapFocusCategory, setMapFocusCategory] = useState<MapCategory>('all')
  const [categoryFocusRequest, setCategoryFocusRequest] = useState(1)
  const categoryFocusFrame = useRef<number | null>(null)
  const categoryFocusTimer = useRef<number | null>(null)
  const [spotFocusCenter, setSpotFocusCenter] = useState<Coordinate | null>(null)
  const [spotTypeFilter, setSpotTypeFilter] = useState<SpotType | 'all'>('all')
  const inlineMountainDetail = screen === 'map' && mapCategory === 'mountain'
  const [reviewKindPickerOpen, setReviewKindPickerOpen] = useState(false)
  const mapScrollTop = useRef(0)
  const reviewPickerRef = useRef<HTMLElement>(null)
  const [detailSpotId, setDetailSpotId] = useState(initialSpotTargetType && initialSpotId ? `${initialSpotTargetType}:${initialSpotId}` : initialSpotId ?? '')
  const [detailCourseId, setDetailCourseId] = useState(initialCourseId ?? '')
  const [courseSpotsOnly, setCourseSpotsOnly] = useState(true)
  const [galleryPhotoId, setGalleryPhotoId] = useState<string | null>(null)
  const [galleryKind, setGalleryKind] = useState<ReviewKind>('spot')
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null)
  const [detailSpotFocus, setDetailSpotFocus] = useState<{ coordinate: Coordinate; request: number; zoom: number } | null>(null)
  const [draft, setDraft] = useState<ReviewDraft>(() => blankDraft(initialReviewKind ?? 'mountain', initialReviewKind === 'mountain' ? initialMountainId ?? '' : ''))
  const [registrationError, setRegistrationError] = useState<RegistrationError | null>(null)
  const [pickerSpotId, setPickerSpotId] = useState<string | null>(null)
  const [spotEligibility, setSpotEligibility] = useState<{ status: 'idle' | 'loading' | 'eligible' | 'ineligible'; message: string; alreadyReviewed?: boolean }>({ status: 'idle', message: '' })
  const spotEligibilityRequest = useRef<AbortController | null>(null)
  useEffect(() => {
    if (screen !== 'newSpot' && screen !== 'spotPicker') spotEligibilityRequest.current?.abort()
  }, [screen])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null)
  const toastId = useRef(0)
  const notify = useCallback((message: string) => {
    const id = ++toastId.current
    setToast({ id, message })
    window.setTimeout(() => setToast(current => current?.id === id ? null : current), 2800)
  }, [])
  const detailSpotForHeight = spots.find(spot => spot.id === detailSpotId)
  const compactEmptySpot = screen === 'spotDetail' && !!detailSpotForHeight && !isSpotHidden(votes[detailSpotId])
    && detailSpotForHeight.baselinePhotos === 0 && detailSpotForHeight.photos.length === 0
    && detailSpotForHeight.baselineReviews === 0
    && !reviews.some(review => review.kind === 'spot' && review.targetId === detailSpotForHeight.id)
  const detailKey = screen === 'spotDetail' ? `spot:${detailSpotId}` : screen === 'courseDetail' ? `course:${detailCourseId}` : `mountain:${mountainId}`
  const mapSheetCanReachLimit = screen === 'map' && !inlineMountainDetail && (mapCategory === 'all' || mapCategory === 'spot' || mapCategory === 'course')
  const { rootRef, style: sheetStyle, peek: sheetPeek, collapsed: sheetCollapsed, detailReady: sheetDetailReady,
    level: sheetLevel, reset: resetSheet, handleProps } = useCommunitySheet(isDetail || inlineMountainDetail, mapSheetCanReachLimit, compactEmptySpot, screen === 'spotDetail' || screen === 'courseDetail', screen === 'spotDetail', detailKey)
  const hideSheetBody = sheetPeek && !isDetail && !inlineMountainDetail
  useEffect(() => {
    const controller = new AbortController()
    void mountainApi.list(controller.signal).then(result => {
      const loaded = result.map(toMountain)
      setMountains(loaded)
      const requestedName = initialMountainId ? legacyMountainNames[initialMountainId] : undefined
      const selected = initialMountainId
        ? loaded.find(item => item.id === initialMountainId || item.externalId === initialMountainId || item.name === requestedName)
        : undefined
      if (selected) setMountainId(selected.id)
    }).catch(error => {
      if (!controller.signal.aborted) notify(error instanceof Error ? error.message : '산 정보를 불러오지 못했습니다.')
    })
    return () => controller.abort()
  }, [initialMountainId, notify])

  useEffect(() => {
    if (!mountainId) return
    const controller = new AbortController()
    setCommunityLoading(true)
    setCourses([])
    setSpots([])
    setMapSpots([])
    setReviews([])
    setVotes({})
    setMountainSummary(null)
    const courseAndEligibility = Promise.all([
      communityApi.courses(mountainId, controller.signal),
      initialScreen === 'review' ? communityApi.mountainEligibility(mountainId, controller.signal)
        : (initialScreen === 'newSpot' || initialScreen === 'spotPicker') && spotRegistrationMode !== 'active'
          ? communityApi.eligibleHikes(mountainId, controller.signal) : Promise.resolve(null),
    ]).then(([courseResult, initialReviewEligibility]) => {
      const loadedCourses = courseResult.map(toCourse)
      if (controller.signal.aborted) return
      setCourses(loadedCourses)
      const activeCourse = activeHike?.hikeRecordId && spotRegistrationMode === 'active'
        ? findCommunityCourse(loadedCourses, activeHike.courseId)
        : undefined
      const initialReviewHikes = initialReviewEligibility
        ? toEligibleHikes(initialReviewEligibility, loadedCourses, mountainId).filter(hike => !initialHikeRecordId || hike.id === initialHikeRecordId)
        : []
      if ((initialScreen === 'newSpot' || initialScreen === 'spotPicker') && spotRegistrationMode === 'postHike') {
        setSpotHikesLookup({ mountainId, status: 'loaded' })
      }
      const eligibleHikes = spotRegistrationMode === 'active'
        ? activeCourse && activeHike?.hikeRecordId
          ? [{ id: String(activeHike.hikeRecordId), courseId: activeCourse.id, mountainId,
            courseName: activeCourse.name, distanceKm: activeCourse.distanceKm, finishedAt: activeHike.startedAt }]
          : []
        : initialScreen === 'newSpot' || initialScreen === 'spotPicker'
          ? withActiveSpotHike(initialReviewHikes, activeHike, loadedCourses, mountainId, initialHikeRecordId) : []
      setEligibleCourses(eligibleHikes)
      if (initialScreen === 'newSpot' || initialScreen === 'spotPicker') {
        setReviewEligibleCourses(eligibleHikes)
        setDraft(current => current.kind === 'spot' && current.completedHikeId
          ? current : { ...blankDraft('spot', ''), completedHikeId: eligibleHikes[0]?.id })
      }
      if (initialScreen === 'review') setReviewEligibleCourses(initialReviewHikes)
      setSpotHikeId(current => eligibleHikes.some(hike => hike.id === current) ? current : eligibleHikes[0]?.id ?? '')
      setDraft(current => current.kind === 'mountain' && !current.completedHikeId && initialReviewHikes[0]
        ? { ...current, targetId: mountainId, completedHikeId: initialReviewHikes[0].id }
        : current)
      const requestedCourse = findCommunityCourse(loadedCourses, initialCourseId)
      setDetailCourseId(current => requestedCourse?.id
        ?? (loadedCourses.some(course => course.id === current) ? current : loadedCourses[0]?.id ?? ''))
    }).catch(error => {
      if (!controller.signal.aborted && (initialScreen === 'newSpot' || initialScreen === 'spotPicker') && spotRegistrationMode === 'postHike') {
        setSpotHikesLookup({ mountainId, status: 'error' })
      }
      throw error
    })
    const mountainDetail = communityApi.mountainDetail(mountainId, controller.signal).then(detail => {
      if (controller.signal.aborted) return
      setMountainSummary(detail.summary)
      setReviews(detail.reviews.map(toReview))
      setPhotoPage({ key: `mountain:${mountainId}`, items: detail.photos.slice(0, 10).map(photo => toGalleryPhoto(photo, 'mountain')),
        hasNext: detail.photos.length > 10, loading: false, error: false })
    })
    void Promise.all([courseAndEligibility, mountainDetail]).catch(error => {
      if (!controller.signal.aborted) notify(error instanceof Error ? error.message : '커뮤니티 정보를 불러오지 못했습니다.')
    }).finally(() => {
      if (!controller.signal.aborted) setCommunityLoading(false)
    })
    return () => controller.abort()
  }, [activeHike?.courseId, activeHike?.hikeRecordId, activeHike?.startedAt, initialCourseId, initialHikeRecordId, initialScreen, mountainId, notify, spotRegistrationMode])

  useEffect(() => {
    if ((screen !== 'newSpot' && screen !== 'spotPicker') || initialScreen === 'newSpot' || initialScreen === 'spotPicker'
      || spotRegistrationMode === 'active' || !mountainId || courses.length === 0) return
    const controller = new AbortController()
    void communityApi.eligibleHikes(mountainId, controller.signal)
      .then(result => {
        const eligibleHikes = withActiveSpotHike(toEligibleHikes(result, courses, mountainId), activeHike,
          courses, mountainId, initialHikeRecordId)
        setSpotHikesLookup({ mountainId, status: 'loaded' })
        setEligibleCourses(eligibleHikes)
        setReviewEligibleCourses(eligibleHikes)
        setSpotHikeId(current => eligibleHikes.some(hike => hike.id === current) ? current : eligibleHikes[0]?.id ?? '')
        setDraft(current => current.kind === 'spot' && current.completedHikeId
          ? current : { ...blankDraft('spot', ''), completedHikeId: eligibleHikes[0]?.id })
        const completedCourse = courses.find(course => course.id === eligibleHikes[0]?.courseId)
        if (completedCourse) setDetailCourseId(completedCourse.id)
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setSpotHikesLookup({ mountainId, status: 'error' })
          notify(error instanceof Error ? error.message : '최근 산행 정보를 불러오지 못했어요.')
        }
      })
    return () => controller.abort()
  }, [activeHike?.courseId, activeHike?.hikeRecordId, activeHike?.startedAt, courses, initialHikeRecordId,
    initialScreen, mountainId, notify, screen, spotRegistrationMode])

  const listSpot = spots.find(item => item.id === detailSpotId)
  const reviewListKey = screen === 'mountainReviewList' ? `mountain:${mountainId}`
    : screen === 'spotReviewList' && listSpot ? `spot:${mountainId}:${listSpot.id}`
      : screen === 'courseReviewList' ? `course:${detailCourseId}` : ''
  useEffect(() => {
    if (!reviewListKey || !mountainId) return
    const controller = new AbortController()
    const kind: ReviewKind = screen === 'mountainReviewList' ? 'mountain' : screen === 'spotReviewList' ? 'spot' : 'course'
    const targetId = kind === 'mountain' ? mountainId : kind === 'spot' ? detailSpotId : detailCourseId
    const request = kind === 'mountain' ? communityApi.mountainReviews(mountainId, controller.signal, 21)
      : kind === 'spot' ? communityApi.spotReviews(mountainId, listSpot!.targetType, listSpot!.targetId, controller.signal, 21)
        : communityApi.courseReviews(mountainId, detailCourseId, controller.signal, 21)
    reviewListBusy.current = true
    setReviewList({ key: reviewListKey, items: [], hasNext: false, loading: true, error: false })
    void request.then(result => {
      if (!controller.signal.aborted) setReviewList({ key: reviewListKey, items: result.slice(0, 20).map(review => ({ ...toReview(review), targetId })),
        hasNext: result.length > 20, loading: false, error: false })
    }).catch(error => {
      if (!controller.signal.aborted) { setReviewList({ key: reviewListKey, items: [], hasNext: false, loading: false, error: true }); notify(error instanceof Error ? error.message : '후기를 불러오지 못했습니다.') }
    }).finally(() => { if (!controller.signal.aborted) reviewListBusy.current = false })
    return () => controller.abort()
  }, [detailCourseId, detailSpotId, listSpot?.targetId, listSpot?.targetType, mountainId, notify, reviewListKey, reviewListRetry, screen])

  useEffect(() => {
    if (!reviewListKey || reviewList.key !== reviewListKey || !reviewList.hasNext || reviewList.error) return
    const end = reviewListEnd.current
    if (!end) return
    const controller = new AbortController()
    const observer = new IntersectionObserver(entries => {
      if (!entries[0]?.isIntersecting || reviewListBusy.current) return
      reviewListBusy.current = true
      const kind: ReviewKind = screen === 'mountainReviewList' ? 'mountain' : screen === 'spotReviewList' ? 'spot' : 'course'
      const targetId = kind === 'mountain' ? mountainId : kind === 'spot' ? detailSpotId : detailCourseId
      const offset = reviewList.items.length
      const request = kind === 'mountain' ? communityApi.mountainReviews(mountainId, controller.signal, 21, offset)
        : kind === 'spot' ? communityApi.spotReviews(mountainId, listSpot!.targetType, listSpot!.targetId, controller.signal, 21, offset)
          : communityApi.courseReviews(mountainId, detailCourseId, controller.signal, 21, offset)
      setReviewList(current => ({ ...current, loading: true }))
      void request.then(result => {
        if (controller.signal.aborted) return
        setReviewList(current => ({ ...current, items: [...current.items, ...result.slice(0, 20).map(review => ({ ...toReview(review), targetId }))],
          hasNext: result.length > 20, loading: false, error: false }))
      }).catch(error => {
        if (!controller.signal.aborted) { setReviewList(current => ({ ...current, loading: false, error: true })); notify(error instanceof Error ? error.message : '후기를 더 불러오지 못했습니다.') }
      }).finally(() => { if (!controller.signal.aborted) reviewListBusy.current = false })
    }, { rootMargin: '160px' })
    observer.observe(end)
    return () => { observer.disconnect(); controller.abort() }
  }, [detailCourseId, detailSpotId, listSpot?.targetId, listSpot?.targetType, mountainId, notify, reviewList.error, reviewList.hasNext, reviewList.items.length, reviewList.key, reviewListKey, screen])

  const reportMapBounds = useCallback((bounds: CommunityMapBounds) => {
    setMapBounds(current => current && current.west === bounds.west && current.south === bounds.south
      && current.east === bounds.east && current.north === bounds.north ? current : bounds)
  }, [])

  const registrationHike = eligibleCourses.find(hike => hike.id === spotHikeId)
  const registrationCourse = spotRegistrationMode === 'active'
    ? findCommunityCourse(courses, activeHike?.courseId)
    : initialHikeRecordId
      ? findCommunityCourse(courses, initialCourseId) ?? courses.find(course => course.id === registrationHike?.courseId)
      : courses.find(course => course.id === registrationHike?.courseId)
  const registrationSpotKey = `${mountainId}:${registrationCourse?.id ?? ''}`
  const registrationSpots = registrationSpotPage.key === registrationSpotKey ? registrationSpotPage.spots : []
  useEffect(() => {
    if ((screen !== 'spotPicker' && screen !== 'newSpot') || !mountainId || !registrationCourse?.id) return
    const controller = new AbortController()
    const key = `${mountainId}:${registrationCourse.id}`
    void communityApi.courseSpots(registrationCourse.id, controller.signal).then(result => {
      if (controller.signal.aborted) return
      const loaded = result.map(toMapSpot)
      setRegistrationSpotPage({ key, spots: loaded })
      setSpots(current => {
        const merged = new Map(current.map(spot => [spot.id, spot]))
        loaded.forEach(spot => { if (!merged.has(spot.id)) merged.set(spot.id, spot) })
        return [...merged.values()]
      })
    }).catch(error => {
      if (!controller.signal.aborted) notify(error instanceof Error ? error.message : '코스 스팟을 불러오지 못했습니다.')
    })
    return () => controller.abort()
  }, [mountainId, notify, registrationCourse?.id, screen])

  useEffect(() => {
    if (!mountainId || !mapBounds || !['map', 'spotDetail', 'courseDetail'].includes(screen)) return
    if (screen === 'courseDetail' && !courseSpotsOnly) {
      setMapSpots([])
      shownMapSpotKey.current = ''
      return
    }
    const detailCourse = screen === 'courseDetail' ? findCommunityCourse(courses, detailCourseId) : undefined
    if (screen === 'courseDetail' && !detailCourse) return
    const controller = new AbortController()
    const type = screen === 'map' && mapCategory === 'spot' && spotTypeFilter !== 'all'
      ? toSpotType(spotTypeFilter) : undefined
    const courseId = screen === 'courseDetail' && courseSpotsOnly ? detailCourse?.id : undefined
    const cacheKey = `${screen}:${mountainId}:${type ?? 'all'}:${courseId ?? 'all'}`
    const cached = mapSpotCache.current.get(cacheKey)
    if (cached && Date.now() - cached.fetchedAt < MAP_SPOT_CACHE_MS && coversMapBounds(cached.bounds, mapBounds)) {
      if ((screen === 'map' || screen === 'courseDetail') && shownMapSpotKey.current !== cacheKey) {
        setMapSpots(cached.spots.map(toMapSpot))
        shownMapSpotKey.current = cacheKey
      }
      return
    }
    if ((screen === 'map' || screen === 'courseDetail') && shownMapSpotKey.current !== cacheKey) {
      setMapSpots([])
      shownMapSpotKey.current = cacheKey
    }
    const queryBounds = bufferMapBounds(mapBounds)
    const spotRequest = courseId
      ? communityApi.courseSpots(courseId, controller.signal, type)
      : communityApi.spots(mountainId, queryBounds, controller.signal, type)
    void spotRequest.then(result => {
      if (controller.signal.aborted) return
      mapSpotCache.current.set(cacheKey, { bounds: queryBounds, spots: result, fetchedAt: Date.now() })
      const loaded = result.map(toMapSpot)
      if (screen === 'map' || screen === 'courseDetail') setMapSpots(loaded)
      setSpots(current => {
        const merged = new Map(current.map(spot => [spot.id, spot]))
        loaded.forEach(spot => { if (!merged.has(spot.id)) merged.set(spot.id, spot) })
        return [...merged.values()]
      })
    }).catch(error => {
      if (!controller.signal.aborted) notify(error instanceof Error ? error.message : '주변 스팟을 불러오지 못했습니다.')
    })
    return () => controller.abort()
  }, [courses, detailCourseId, courseSpotsOnly, mapBounds, mapCategory, mountainId, notify, screen, spotTypeFilter])

  const listType = mapCategory === 'spot' && spotTypeFilter !== 'all' ? toSpotType(spotTypeFilter) : undefined
  useEffect(() => {
    if (!mountainId || screen !== 'map' || (mapCategory !== 'all' && mapCategory !== 'spot')) return
    const controller = new AbortController()
    const spotListKey = `${mountainId}:${listType ?? 'all'}`
    const keepCurrentList = shownSpotListKey.current === spotListKey
    shownSpotListKey.current = spotListKey
    spotListBusy.current = true
    setSpotListLoading(true)
    if (!keepCurrentList) {
      setListedSpots([])
      setSpotListCursor(null)
      setSpotListHasNext(false)
    }
    setSpotListError(false)
    void communityApi.spotList(mountainId, controller.signal, listType).then(page => {
      if (controller.signal.aborted) return
      const loaded = page.items.map(toSpot)
      setListedSpots(current => {
        if (!keepCurrentList) return loaded
        const loadedIds = new Set(loaded.map(spot => spot.id))
        return [...loaded, ...current.filter(spot => !loadedIds.has(spot.id))]
      })
      setSpots(current => {
        const merged = new Map(current.map(spot => [spot.id, spot]))
        loaded.forEach(spot => merged.set(spot.id, spot))
        return [...merged.values()]
      })
      setSpotListCursor(page.nextCursor)
      setSpotListHasNext(page.hasNext)
    }).catch(error => {
      if (!controller.signal.aborted) { setSpotListError(true); notify(error instanceof Error ? error.message : '스팟 목록을 불러오지 못했습니다.') }
    }).finally(() => {
      if (!controller.signal.aborted) { spotListBusy.current = false; setSpotListLoading(false) }
    })
    return () => controller.abort()
  }, [listType, mapCategory, mountainId, notify, screen, spotListFirstRetry])

  useEffect(() => {
    if (screen !== 'map' || mapCategory !== 'spot' || !spotListHasNext || !spotListCursor) return
    const root = rootRef.current?.querySelector<HTMLElement>('.community-page__sheet--map .af-bottom-sheet__content')
    const end = spotListEnd.current
    if (!root || !end) return
    const controller = new AbortController()
    const observer = new IntersectionObserver(entries => {
      if (!entries[0]?.isIntersecting || spotListBusy.current) return
      spotListBusy.current = true
      setSpotListLoading(true)
      setSpotListError(false)
      void communityApi.spotList(mountainId, controller.signal, listType, spotListCursor).then(page => {
        if (controller.signal.aborted) return
        const loaded = page.items.map(toSpot)
        setListedSpots(current => {
          const merged = new Map(current.map(spot => [spot.id, spot]))
          loaded.forEach(spot => merged.set(spot.id, spot))
          return [...merged.values()]
        })
        setSpots(current => {
          const merged = new Map(current.map(spot => [spot.id, spot]))
          loaded.forEach(spot => merged.set(spot.id, spot))
          return [...merged.values()]
        })
        setSpotListCursor(page.nextCursor)
        setSpotListHasNext(page.hasNext)
      }).catch(error => {
        if (!controller.signal.aborted) { setSpotListError(true); notify(error instanceof Error ? error.message : '스팟 목록을 더 불러오지 못했습니다.') }
      }).finally(() => {
        if (!controller.signal.aborted) { spotListBusy.current = false; setSpotListLoading(false) }
      })
    }, { root, rootMargin: '120px' })
    observer.observe(end)
    return () => { observer.disconnect(); controller.abort() }
  }, [listType, mapCategory, mountainId, notify, rootRef, screen, spotListCursor, spotListHasNext, spotListNextRetry])

  useEffect(() => {
    if (!initialSpotId) return
    const match = spots.find(spot => spot.targetId === initialSpotId)
    if (match) setDetailSpotId(current => current === initialSpotId ? match.id : current)
  }, [initialSpotId, spots])

  useEffect(() => {
    if (screen !== 'spotDetail' || !mountainId) return
    const match = /^(FACILITY|USER_SPOT):([1-9]\d*)$/.exec(detailSpotId)
    if (!match) return
    const controller = new AbortController()
    setSpotDetailFailure('')
    setPhotoPage({ key: `spot:${mountainId}:${detailSpotId}`, items: [], hasNext: false, loading: true, error: false })
    void communityApi.spotDetail(mountainId, match[1] as CommunitySpotDto['targetType'], match[2], controller.signal).then(result => {
      if (controller.signal.aborted) return
      const spot = toSpot(result)
      setSpots(current => {
        const merged = new Map(current.map(item => [item.id, item]))
        merged.set(spot.id, spot)
        return [...merged.values()]
      })
      setDetailSpotFocus(current => current
        && current.coordinate[0] === spot.coordinate[0] && current.coordinate[1] === spot.coordinate[1]
        ? current : { coordinate: spot.coordinate, request: (current?.request ?? 0) + 1, zoom: 16 })
      setVotes(current => ({ ...current, [spot.id]: toVote(result) }))
      setReviews(current => [
        ...current.filter(review => review.kind !== 'spot' || review.targetId !== spot.id),
        ...result.reviews.map(review => ({ ...toReview(review), targetId: spot.id })),
      ])
      setPhotoPage({
        key: `spot:${mountainId}:${spot.id}`,
        items: result.photos.slice(0, 10).map(photo => toGalleryPhoto(photo, 'spot')),
        hasNext: result.photos.length > 10,
        loading: false,
        error: false,
      })
    }).catch(error => {
      if (!controller.signal.aborted) setSpotDetailFailure(error instanceof Error ? error.message : '스팟 상세를 불러오지 못했습니다.')
    })
    return () => controller.abort()
  }, [detailSpotId, mountainId, screen, spotDetailRetry])

  useLayoutEffect(() => {
    if (screen !== 'map') return
    const content = rootRef.current?.querySelector<HTMLElement>('.community-page__sheet--map .af-bottom-sheet__content')
    if (!content) return
    content.scrollTop = mapScrollTop.current
    const saveScroll = () => { mapScrollTop.current = content.scrollTop }
    content.addEventListener('scroll', saveScroll, { passive: true })
    return () => content.removeEventListener('scroll', saveScroll)
  }, [screen, mapCategory, rootRef])
  useEffect(() => {
    if (!reviewKindPickerOpen) return
    const trigger = document.activeElement as HTMLElement | null
    reviewPickerRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    return () => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }) }
  }, [reviewKindPickerOpen])
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      // 사진 후기는 방향키로 사진을 넘기므로 제목 대신 사진 영역(이름: 사진 후기, 좌우로 밀거나 방향키로 사진 이동)에 포커스를 둔다.
      const photoReview = screen === 'photoReview' ? rootRef.current?.querySelector<HTMLElement>('.community-gallery-review') : null
      if (photoReview) { photoReview.focus({ preventScroll: true }); return }
      const heading = rootRef.current?.querySelector<HTMLElement>('.af-top-bar__title')
      heading?.setAttribute('tabindex', '-1')
      heading?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [screen, rootRef])
  const mountain = mountains.find(item => item.id === mountainId)
    ?? { id: '', name: '산', position: MOUNTAIN_SELECT_CENTER }
  const terrainMountainId = mountain.externalId
    ?? Object.entries(legacyMountainNames).find(([, name]) => name === mountain.name)?.[0]
  const selectMountain = (id: string) => {
    const selected = mountains.find(item => item.id === id)
    if (!selected) return
    setMountainId(id)
    setMountainFocus(current => ({ coordinate: selected.position as Coordinate, request: (current?.request ?? 0) + 1,
      zoom: MOUNTAIN_SELECT_FOCUS_ZOOM, resetZoom: true }))
  }
  const visibleSpots = useMemo(() => spots.filter(spot => spot.mountainId === mountainId && !isSpotHidden(votes[spot.id])), [spots, votes, mountainId])
  const visibleMapSpots = useMemo(() => mapSpots.filter(spot => spot.mountainId === mountainId && !isSpotHidden(votes[spot.id])), [mapSpots, votes, mountainId])
  const filteredSpots = useMemo(() => mapCategory === 'spot' && spotTypeFilter !== 'all'
    ? visibleMapSpots.filter(spot => spot.type === spotTypeFilter) : visibleMapSpots, [mapCategory, spotTypeFilter, visibleMapSpots])
  const visibleListedSpots = listedSpots.filter(spot => !isSpotHidden(votes[spot.id]))
  const visibleCourseTargets = useMemo(() => courses.filter(course => course.mountainId === mountainId), [courses, mountainId])
  const allCourseRoutes = useMemo(() => visibleCourseTargets.map(course => ({
    id: course.id, color: communityCourseColor(course.id), coordinates: course.coordinates,
  })), [visibleCourseTargets])
  const showAllCourseRoutes = screen === 'map' || screen === 'mountainDetail' || screen === 'spotDetail'
  const mapFocus = useMemo(() => {
    const mountainCenter = mountain.position as Coordinate
    const coordinate = mapFocusCategory === 'spot' ? spotFocusCenter ?? mountainCenter : mountainCenter
    const verticalOffset = mapFocusCategory === 'all' || mapFocusCategory === 'course' ? -20 : undefined
    return { coordinate, request: categoryFocusRequest, zoom: CATEGORY_MAP_ZOOM[mapFocusCategory], resetZoom: true, resetOrientation: true, verticalOffset }
  }, [mountain.position, mapFocusCategory, categoryFocusRequest, spotFocusCenter])
  const selectedSpot = spots.find(spot => spot.id === detailSpotId)
  const selectedCourse = useMemo(() => courses.find(course => course.id === detailCourseId && course.mountainId === mountainId)
    ?? visibleCourseTargets[0] ?? { id: '', mountainId, name: '코스', coordinates: [mountain.position],
      distanceKm: 0, baselinePhotos: 0, baselineReviews: 0, seedQuote: '' },
  [courses, detailCourseId, mountainId, mountain.position, visibleCourseTargets])
  const selectedCourseColor = communityCourseColor(selectedCourse.id)
  useEffect(() => {
    if (screen === 'courseDetail') setCourseSpotsOnly(true)
  }, [detailCourseId, screen])
  const spotRegistrationCourses = useMemo<SpotRegistrationCourse[]>(() => eligibleCourses.flatMap(hike => {
    const course = visibleCourseTargets.find(item => item.id === hike.courseId)
    return course ? [{ hikeRecordId: hike.id, courseId: course.id, name: course.name, finishedAt: hike.finishedAt,
      coordinates: course.coordinates, isActive: hike.id === String(activeHike?.hikeRecordId) }] : []
  }), [activeHike?.hikeRecordId, eligibleCourses, visibleCourseTargets])
  const mountainDetailFocus = useMemo(() => ({ coordinate: mountain.position as Coordinate, request: 1, zoom: MOUNTAIN_DETAIL_ZOOM, resetZoom: true, verticalOffset: 44 }), [mountain.position])
  const courseDetailFocus = useMemo(() => ({ coordinate: courseCenter(selectedCourse), request: 1 }), [selectedCourse])
  const selectedSpotHidden = selectedSpot ? isSpotHidden(votes[selectedSpot.id]) : false
  useEffect(() => {
    if (screen !== 'spotDetail' || !selectedSpotHidden) return
    const frame = window.requestAnimationFrame(() => {
      const heading = rootRef.current?.querySelector<HTMLElement>('.community-page__sheet .af-empty-state__title')
      heading?.setAttribute('tabindex', '-1')
      heading?.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [screen, selectedSpotHidden, rootRef])
  const draftSpot = spots.find(spot => spot.id === draft.targetId)
  const activePhotoKind: ReviewKind | null = screen === 'photoAlbum' || screen === 'photoReview' ? galleryKind
    : screen === 'mountainDetail' || (screen === 'map' && mapCategory === 'mountain') ? 'mountain'
      : screen === 'spotDetail' ? 'spot' : screen === 'courseDetail' ? 'course' : null
  const activePhotoKey = activePhotoKind === 'mountain' ? `mountain:${mountainId}`
    : activePhotoKind === 'spot' && selectedSpot ? `spot:${mountainId}:${selectedSpot.id}`
      : activePhotoKind === 'course' && selectedCourse.id ? `course:${selectedCourse.id}` : ''
  const spotPhotosLoading = screen === 'spotDetail' && !!selectedSpot
    && (photoPage.key !== activePhotoKey || photoPage.loading)
  useEffect(() => {
    if (screen !== 'photoAlbum' || !activePhotoKind || !activePhotoKey || !mountainId) return
    const controller = new AbortController()
    photoPageBusy.current = true
    setPhotoPage({ key: activePhotoKey, items: [], hasNext: false, loading: true, error: false })
    void fetchPhotos(activePhotoKind, mountainId, selectedSpot?.targetType, selectedSpot?.targetId,
      selectedCourse.id, controller.signal, 0).then(result => {
      if (!controller.signal.aborted) setPhotoPage({ key: activePhotoKey,
        items: result.slice(0, 10).map(photo => toGalleryPhoto(photo, activePhotoKind)),
        hasNext: result.length > 10, loading: false, error: false })
    }).catch(error => {
      if (!controller.signal.aborted) { setPhotoPage({ key: activePhotoKey, items: [], hasNext: false, loading: false, error: true }); notify(error instanceof Error ? error.message : '사진을 불러오지 못했습니다.') }
    }).finally(() => { if (!controller.signal.aborted) photoPageBusy.current = false })
    return () => { controller.abort(); photoPageBusy.current = false }
  }, [activePhotoKey, activePhotoKind, mountainId, notify, photoPageRetry, screen, selectedCourse.id, selectedSpot?.targetId, selectedSpot?.targetType])
  useEffect(() => {
    if (!activePhotoKind || !activePhotoKey || !mountainId || screen === 'photoAlbum' || screen === 'photoReview') return
    if (activePhotoKind === 'spot') return
    const controller = new AbortController()
    photoPageBusy.current = true
    setPhotoPage({ key: activePhotoKey, items: [], hasNext: false, loading: true, error: false })
    const request = activePhotoKind === 'mountain' ? communityApi.mountainDetail(mountainId, controller.signal)
      : communityApi.courseDetail(mountainId, selectedCourse.id, controller.signal)
    void request.then(result => {
      if (controller.signal.aborted) return
      const targetId = activePhotoKind === 'mountain' ? mountainId : selectedCourse.id
      setReviews(current => [
        ...current.filter(review => review.kind !== activePhotoKind || review.targetId !== targetId),
        ...result.reviews.map(review => ({ ...toReview(review), targetId })),
      ])
      if ('summary' in result) setMountainSummary(result.summary as CommunityMountainReviewSummaryDto)
      setPhotoPage({ key: activePhotoKey, items: result.photos.slice(0, 10).map(photo => toGalleryPhoto(photo, activePhotoKind)),
        hasNext: result.photos.length > 10, loading: false, error: false })
    }).catch(error => {
      if (!controller.signal.aborted) { setPhotoPage({ key: activePhotoKey, items: [], hasNext: false, loading: false, error: true }); notify(error instanceof Error ? error.message : '사진과 후기를 불러오지 못했습니다.') }
    }).finally(() => { if (!controller.signal.aborted) photoPageBusy.current = false })
    return () => controller.abort()
  }, [activePhotoKey, activePhotoKind, mountainId, notify, photoPageRetry, screen, selectedCourse.id])
  const currentReviews = (kind: ReviewKind, targetId: string) => reviews.filter(review => review.kind === kind && review.targetId === targetId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const mountainReviews = currentReviews('mountain', mountainId)
  const mountainReviewTotal = mountainSummary?.reviewCount ?? mountainReviews.length
  const mountainRating = mountainSummary?.averageRating ?? null
  const mountainPhotos = mountainReviews.flatMap(review => review.photos)
  const mountainPhotoTotal = mountainSummary?.photoCount ?? mountainPhotos.length
  const reviewEligibilityMessage = spotRegistrationMode === 'active'
    ? '진행 중인 산행 기록을 확인할 수 없어요. 등산 화면에서 다시 시도해 주세요.'
    : '산행 완료 후 24시간 이내에만 작성할 수 있어요.'
  const selectedSpotReviews = selectedSpot ? currentReviews('spot', selectedSpot.id) : []
  const spotGalleryPhotos = selectedSpot && photoPage.key === `spot:${mountainId}:${selectedSpot.id}` ? photoPage.items : []
  const courseReviews = currentReviews('course', selectedCourse.id)
  const courseRating = selectedCourse.averageRating ?? (() => {
    const ratings = courseReviews.flatMap(review => review.rating == null ? [] : [review.rating])
    return ratings.length > 0 ? ratings.reduce((total, rating) => total + rating, 0) / ratings.length : undefined
  })()
  const mountainGalleryPhotos = photoPage.key === `mountain:${mountainId}` ? photoPage.items : []
  const mountainPreviewPhoto = mountainGalleryPhotos[0]?.src ?? mountainPhotos[0]
  const courseGalleryPhotos = photoPage.key === `course:${selectedCourse.id}` ? photoPage.items : []
  const fullReviews = reviewList.key === reviewListKey ? reviewList.items : []
  const fullReviewPhotos: CommunityGalleryPhoto[] = fullReviews.flatMap(review => review.photos.map((src, index) => ({
    id: `${review.id}-${index}`, src, review, environment: index === 0 ? review.environment : undefined, source: 'review' as const,
  })))
  const lightboxPhoto = fullReviewPhotos.find(photo => photo.id === lightboxPhotoId)
  const lightboxReviewPhotos = lightboxPhoto
    ? fullReviewPhotos.filter(photo => photo.review?.id === lightboxPhoto.review?.id)
    : []
  const lightboxPhotoIndex = lightboxReviewPhotos.findIndex(photo => photo.id === lightboxPhotoId)
  const changeLightboxPhoto = (offset: number) => {
    const next = lightboxReviewPhotos[lightboxPhotoIndex + offset]
    if (next) setLightboxPhotoId(next.id)
  }
  const fullReviewStatus = reviewList.key === reviewListKey && <>
    {(reviewList.loading || reviewList.hasNext) && <div ref={reviewListEnd}>{reviewList.loading && <CommunityReviewSkeleton count={fullReviews.length === 0 ? 3 : 1} />}</div>}
    {reviewList.error && <button type="button" className="community-inline-link" onClick={() => {
      if (fullReviews.length === 0) setReviewListRetry(current => current + 1)
      else setReviewList(current => ({ ...current, error: false }))
    }}>후기 목록 다시 불러오기</button>}
  </>
  const galleryPhotos = galleryKind === 'mountain' ? mountainGalleryPhotos : galleryKind === 'course' ? courseGalleryPhotos : spotGalleryPhotos
  const galleryTitle = galleryKind === 'mountain' ? mountain.name : galleryKind === 'course' ? selectedCourse.name : selectedSpot?.name ?? '스팟'
  const selectedGalleryIndex = galleryPhotos.findIndex(photo => photo.id === galleryPhotoId)
  const selectedGalleryPhoto = galleryPhotos[selectedGalleryIndex]
  useEffect(() => {
    if (screen !== 'photoReview' || !galleryPhotoId) return
    const photoId = Number(galleryPhotoId.replace(/^photo:/, ''))
    if (!Number.isSafeInteger(photoId) || photoId <= 0) return
    const controller = new AbortController()
    setDelayedPhotoDetailId('')
    const skeletonTimer = window.setTimeout(() => setDelayedPhotoDetailId(galleryPhotoId), 200)
    setPhotoDetail({ id: galleryPhotoId, photo: null, error: false })
    void communityApi.photoDetail(photoId, controller.signal).then(photo => {
      if (!controller.signal.aborted) setPhotoDetail({ id: galleryPhotoId, photo: toDetailedGalleryPhoto(photo), error: false })
    }).catch(error => {
      if (!controller.signal.aborted) { setPhotoDetail({ id: galleryPhotoId, photo: null, error: true }); notify(error instanceof Error ? error.message : '사진 후기를 불러오지 못했습니다.') }
    }).finally(() => window.clearTimeout(skeletonTimer))
    return () => { controller.abort(); window.clearTimeout(skeletonTimer) }
  }, [galleryPhotoId, notify, photoDetailRetry, screen])
  const renderPhotoStatus = (showInitialSkeleton = true) => <>
    {showInitialSkeleton && (spotPhotosLoading || photoPage.loading && photoPage.items.length === 0
      && (photoPage.key === activePhotoKey || screen === 'photoAlbum')) && <CommunityPhotoSkeleton />}
    {photoPage.key === activePhotoKey && photoPage.error && <button type="button" className="community-inline-link" onClick={() => {
      if (photoPage.items.length === 0) setPhotoPageRetry(current => current + 1)
      else setPhotoPage(current => ({ ...current, error: false }))
    }}>사진 다시 불러오기</button>}
  </>
  useEffect(() => {
    if (!activePhotoKind || !activePhotoKey || photoPage.key !== activePhotoKey || !photoPage.hasNext || photoPage.error) return
    const nearEnd = screen === 'photoReview' && selectedGalleryIndex >= 0 && selectedGalleryIndex >= photoPage.items.length - 2
    const end = screen === 'photoAlbum' ? photoAlbumEnd.current : screen === 'mountainDetail' || screen === 'spotDetail'
      || screen === 'courseDetail' || (screen === 'map' && mapCategory === 'mountain') ? photoStripEnd.current : null
    if (!nearEnd && !end) return
    const controller = new AbortController()
    const load = () => {
      if (photoPageBusy.current) return
      photoPageBusy.current = true
      setPhotoPage(current => ({ ...current, loading: true }))
      void fetchPhotos(activePhotoKind, mountainId, selectedSpot?.targetType, selectedSpot?.targetId, selectedCourse.id, controller.signal, photoPage.items.length).then(result => {
        if (!controller.signal.aborted) setPhotoPage(current => ({ ...current, items: [...current.items, ...result.slice(0, 10).map(photo => toGalleryPhoto(photo, activePhotoKind))],
          hasNext: result.length > 10, loading: false, error: false }))
      }).catch(error => {
        if (!controller.signal.aborted) { setPhotoPage(current => ({ ...current, loading: false, error: true })); notify(error instanceof Error ? error.message : '사진을 더 불러오지 못했습니다.') }
      }).finally(() => { if (!controller.signal.aborted) photoPageBusy.current = false })
    }
    if (nearEnd) { load(); return () => controller.abort() }
    const root = screen === 'photoAlbum' ? end?.closest<HTMLElement>('.community-gallery-album')
      : end === photoStripEnd.current ? end?.parentElement : null
    const observer = new IntersectionObserver(entries => { if (entries[0]?.isIntersecting) load() }, { root, rootMargin: '160px' })
    observer.observe(end!)
    return () => { observer.disconnect(); controller.abort() }
  }, [activePhotoKey, activePhotoKind, mapCategory, mountainId, notify, photoPage.error, photoPage.hasNext, photoPage.items.length, photoPage.key, screen, selectedCourse.id, selectedGalleryIndex, selectedSpot?.targetId, selectedSpot?.targetType])
  const move = (next: CommunityScreen) => { setErrors({}); setReviewKindPickerOpen(false); resetSheet(); setScreens(current => [...current, next]) }
  const scheduleMapFocus = (category: MapCategory, delay: number) => {
    if (categoryFocusFrame.current !== null) window.cancelAnimationFrame(categoryFocusFrame.current)
    if (categoryFocusTimer.current !== null) window.clearTimeout(categoryFocusTimer.current)
    categoryFocusTimer.current = window.setTimeout(() => {
      categoryFocusFrame.current = window.requestAnimationFrame(() => {
        setMapFocusCategory(category)
        setCategoryFocusRequest(current => current + 1)
        categoryFocusFrame.current = null
      })
      categoryFocusTimer.current = null
    }, delay)
  }
  const confirmMountainSelection = () => {
    if (!mountainId) return
    mapScrollTop.current = 0
    setMapCategory('all')
    setMapFocusCategory('all')
    setSpotTypeFilter('all')
    move('map')
    scheduleMapFocus('all', 240)
  }
  const back = () => {
    setErrors({})
    resetSheet()
    if (screens.length === 1) { onExit?.(); return }
    setScreens(current => current.slice(0, -1))
  }
  const registerReview = (start: () => void) => start()
  const showDetail = (kind: ReviewKind, targetId?: string) => {
    if (screen === 'map') mapScrollTop.current = rootRef.current?.querySelector<HTMLElement>('.community-page__sheet--map .af-bottom-sheet__content')?.scrollTop ?? mapScrollTop.current
    if (kind === 'spot' && targetId) focusSpot(targetId)
    if (kind === 'course' && targetId) setDetailCourseId(findCommunityCourse(visibleCourseTargets, targetId)?.id ?? targetId)
    move(kind === 'mountain' ? 'mountainDetail' : kind === 'spot' ? 'spotDetail' : 'courseDetail')
  }
  const changeMapCategory = (category: MapCategory) => {
    mapScrollTop.current = 0
    setReviewKindPickerOpen(false)
    resetSheet()
    if (category === 'spot') {
      setSpotFocusCenter(nearestCoordinate(visibleListedSpots.map(spot => spot.coordinate), mountain.position as Coordinate))
    }
    setMapCategory(category)
    scheduleMapFocus(category, sheetPeek ? 240 : 0)
    const content = rootRef.current?.querySelector<HTMLElement>('.community-page__sheet--map .af-bottom-sheet__content')
    if (content) content.scrollTop = 0
  }
  const changeSpotTypeFilter = (type: SpotType | 'all') => {
    setSpotTypeFilter(type)
    mapScrollTop.current = 0
    const content = rootRef.current?.querySelector<HTMLElement>('.community-page__sheet--map .af-bottom-sheet__content')
    if (content) content.scrollTop = 0
  }
  const openGalleryPhoto = (kind: ReviewKind, id: string) => { setGalleryKind(kind); setGalleryPhotoId(id); move('photoReview') }
  const openGallery = (kind: ReviewKind) => {
    setGalleryKind(kind)
    setPhotoPage({ key: '', items: [], hasNext: false, loading: true, error: false })
    photoPageBusy.current = false
    move('photoAlbum')
  }
  const focusSpot = (id: string) => {
    const spot = spots.find(item => item.id === id)
    if (!spot) return
    setDetailSpotId(id)
    setDetailSpotFocus(current => ({ coordinate: spot.coordinate, request: (current?.request ?? 0) + 1, zoom: 16 }))
  }
  const duplicateReviewMessage = (kind: ReviewKind) => kind === 'mountain'
    ? '오늘 산행에서 해당 산 후기를 이미 작성했어요.'
    : kind === 'course'
      ? '오늘 산행에서 해당 코스 후기를 이미 작성했어요.'
      : '오늘 산행에서 해당 스팟 후기를 이미 작성했어요.'
  const beginReview = async (kind: ReviewKind, targetId: string) => {
    let targetEligibleHikes = eligibleCourses
    if (targetId || kind === 'course') {
      try {
        const targetSpot = kind === 'spot' ? spots.find(spot => spot.id === targetId) : undefined
        const activeSpotHike = targetSpot
          ? withActiveSpotHike([], activeHike, visibleCourseTargets, mountainId, initialHikeRecordId)[0] : undefined
        const [eligibility, activeSpotEligibility] = await Promise.all([kind === 'mountain'
          ? communityApi.mountainEligibility(mountainId)
          : kind === 'course'
            ? targetId
              ? communityApi.courseEligibility(targetId)
              : communityApi.eligibleHikes(mountainId, undefined, true)
            : targetSpot
              ? communityApi.spotEligibility(mountainId, targetSpot.targetType, targetSpot.targetId, undefined,
                screen === 'spotPicker' && spotHikeId ? Number(spotHikeId)
                  : spotRegistrationMode === 'active' ? activeHike?.hikeRecordId : undefined)
              : Promise.resolve(null),
        targetSpot && activeSpotHike && screen !== 'spotPicker'
          ? communityApi.spotEligibility(mountainId, targetSpot.targetType, targetSpot.targetId, undefined,
            Number(activeSpotHike.id)) : Promise.resolve(null)])
        if (!eligibility) { notify('후기를 남길 대상을 찾지 못했습니다.'); return }
        if (eligibility.eligibilityCode !== 'ELIGIBLE' && activeSpotEligibility?.eligibilityCode !== 'ELIGIBLE') {
          notify(activeSpotEligibility?.reason ?? eligibility.reason ?? reviewEligibilityMessage)
          return
        }
        targetEligibleHikes = [
          ...(activeSpotEligibility?.eligibilityCode === 'ELIGIBLE'
            ? toEligibleHikes(activeSpotEligibility, visibleCourseTargets, mountainId) : []),
          ...(eligibility.eligibilityCode === 'ELIGIBLE'
            ? toEligibleHikes(eligibility, visibleCourseTargets, mountainId) : []),
        ].filter(hike => !initialHikeRecordId || hike.id === initialHikeRecordId)
      } catch (error) {
        if (error instanceof CommunityApiError && error.status === 409) {
          notify(duplicateReviewMessage(kind))
          return
        }
        notify(error instanceof Error ? error.message : '후기 작성 조건을 확인하지 못했습니다.')
        return
      }
    }
    if (targetEligibleHikes.length === 0) {
      notify(reviewEligibilityMessage)
      return
    }
    setReviewEligibleCourses(targetEligibleHikes)
    if (kind === 'course') {
      const selected = targetEligibleHikes.find(hike => hike.courseId === targetId) ?? targetEligibleHikes[0]
      if (!selected) { notify(reviewEligibilityMessage); return }
      setDraft({ ...blankDraft(kind, selected.courseId), completedHikeId: selected.id })
    } else setDraft({ ...blankDraft(kind, targetId), completedHikeId: targetEligibleHikes[0].id })
    if (kind === 'spot') {
      setEligibleCourses(targetEligibleHikes)
      setSpotHikeId(targetEligibleHikes[0].id)
      setPickerSpotId(targetId)
      setSpotEligibility({ status: 'eligible', message: '' })
      if (screen !== 'newSpot') move('newSpot')
    } else if (screen !== 'review') move('review')
  }
  const startMapReview = async (kind: ReviewKind) => {
    if (kind === 'mountain') { await beginReview('mountain', mountainId); return }
    if (kind === 'course') { await beginReview('course', initialHikeRecordId ? findCommunityCourse(visibleCourseTargets, initialCourseId)?.id ?? '' : ''); return }
    try {
      const eligibility = await communityApi.eligibleHikes(mountainId)
      const eligibleHikes = withActiveSpotHike(
        toEligibleHikes(eligibility, visibleCourseTargets, mountainId)
          .filter(hike => !initialHikeRecordId || hike.id === initialHikeRecordId),
        activeHike, visibleCourseTargets, mountainId, initialHikeRecordId)
      if (eligibleHikes.length === 0) { notify(reviewEligibilityMessage); return }
      setEligibleCourses(eligibleHikes)
      setReviewEligibleCourses(eligibleHikes)
      setSpotHikeId(eligibleHikes[0].id)
      setDetailCourseId(eligibleHikes[0].courseId)
      setPickerSpotId(null)
      setSpotEligibility({ status: 'idle', message: '' })
      setDraft({ ...blankDraft('spot', ''), completedHikeId: eligibleHikes[0].id })
      if (screen === 'review') setScreens(current => [...current.slice(0, -1), 'newSpot'])
      else if (screen !== 'newSpot') move('newSpot')
    } catch (error) {
      notify(error instanceof Error ? error.message : '최근 산행 정보를 불러오지 못했어요.')
    }
  }
  // 등산 기록 상세에서 후기 종류를 골라 들어오면, 산의 코스를 불러온 뒤 한 번만 기존 후기 작성 흐름을 연다.
  const initialReviewStarted = useRef(false)
  useEffect(() => {
    if (initialScreen === 'newSpot' && initialReviewKind === 'spot') return
    if (!initialReviewKind || initialReviewStarted.current || !mountainId || communityLoading || courses.length === 0) return
    initialReviewStarted.current = true
    void startMapReview(initialReviewKind)
  })
  const updateDraft = (patch: Partial<ReviewDraft>) => {
    setDraft(current => ({ ...current, ...patch }))
    setErrors(current => { const next = { ...current }; for (const key of Object.keys(patch)) delete next[key]; return next })
  }
  const selectRegistrationSpot = (spot: CommunitySpot) => {
    spotEligibilityRequest.current?.abort()
    const controller = new AbortController()
    spotEligibilityRequest.current = controller
    setPickerSpotId(spot.id)
    updateDraft({ kind: 'spot', targetId: spot.id, completedHikeId: spotHikeId })
    setSpotEligibility({ status: 'loading', message: '' })
    setReviewEligibleCourses([])
    void communityApi.spotEligibility(mountainId, spot.targetType, spot.targetId, controller.signal, Number(spotHikeId))
      .then(result => {
        if (controller.signal.aborted) return
        const matchingHike = result.hikes.find(hike => String(hike.hikeRecordId) === spotHikeId)
        if (result.eligibilityCode !== 'ELIGIBLE' || !matchingHike) {
          setSpotEligibility({ status: 'ineligible', message: result.reason ?? reviewEligibilityMessage,
            alreadyReviewed: result.eligibilityCode === 'ALREADY_REVIEWED' || result.eligibilityCode === 'ELIGIBLE' && !matchingHike })
          return
        }
        setReviewEligibleCourses(toEligibleHikes(result, visibleCourseTargets, mountainId))
        setSpotEligibility({ status: 'eligible', message: '' })
      })
      .catch(error => {
        if (!controller.signal.aborted) setSpotEligibility({ status: 'ineligible',
          message: error instanceof Error ? error.message : '후기 작성 조건을 확인하지 못했습니다.' })
      })
  }
  const selectNewSpotPosition = () => {
    spotEligibilityRequest.current?.abort()
    setPickerSpotId(null)
    updateDraft({ kind: 'spot', targetId: '', completedHikeId: spotHikeId })
    setReviewEligibleCourses(eligibleCourses.filter(hike => hike.id === spotHikeId))
    setSpotEligibility({ status: 'idle', message: '' })
  }
  const selectRegistrationCourse = (hikeId: string) => {
    spotEligibilityRequest.current?.abort()
    setSpotHikeId(hikeId)
    setPickerSpotId(null)
    updateDraft({ kind: 'spot', targetId: '', completedHikeId: hikeId })
    setReviewEligibleCourses(eligibleCourses.filter(hike => hike.id === hikeId))
    setSpotEligibility({ status: 'idle', message: '' })
  }
  const submitReview = async (newSpot?: PendingSpotRegistration) => {
    const spotToCreate = newSpot
    if (reviewEligibleCourses.length === 0 || submitting) { notify(reviewEligibilityMessage); return }
    const next: Record<string, string> = {}
    if (draft.kind === 'course' && draft.rating === 0) next.rating = '평점을 선택해 주세요.'
    if (draft.kind === 'spot' && !spotToCreate && !spots.some(spot => spot.id === draft.targetId && !isSpotHidden(votes[spot.id]))) next.target = '후기를 남길 스팟을 선택해 주세요.'
    if (draft.kind === 'course' && !reviewEligibleCourses.some(hike => hike.courseId === draft.targetId && hike.id === draft.completedHikeId)) next.target = '후기를 남길 코스를 다시 선택해 주세요.'
    if (!draft.completedHikeId) next.target = '후기를 작성할 수 있는 산행 기록이 없습니다.'
    if (!draft.content.trim()) next.content = '후기 내용을 입력해 주세요.'
    if (Object.keys(next).length) { setErrors(next); notify(Object.values(next)[0]); return }
    const targetSpot = draft.kind === 'spot' ? spots.find(spot => spot.id === draft.targetId) : undefined
    const representativePhoto = draft.photos[0]
    const environmentMetadata = {
      environmentCapturedAt: representativePhoto?.capturedAt,
      environmentUtcOffsetMinutes: representativePhoto?.captureUtcOffsetMinutes ?? -new Date().getTimezoneOffset(),
    }
    setSubmitting(true)
    let createdSpot: CommunitySpot | undefined
    let created: CommunityReviewDto
    try {
      if (draft.kind === 'spot' && spotToCreate) {
        const result = await communityApi.createSpot(mountainId, {
          clientRequestId: spotToCreate.clientRequestId,
          hikeRecordId: Number(draft.completedHikeId), type: spotToCreate.type, name: spotToCreate.name,
          coordinate: spotToCreate.coordinate, confirmDistinct: spotToCreate.distinct, reviewContent: draft.content.trim(),
          ...environmentMetadata,
        })
        created = result.review
        createdSpot = {
          id: `USER_SPOT:${result.spotId}`, targetId: String(result.spotId), targetType: 'USER_SPOT', name: result.name,
          type: fromSpotType(result.type), coordinate: [result.longitude, result.latitude], mountainId: String(result.mountainId),
          status: result.status, baselinePhotos: 0, baselineReviews: 1, photos: [],
        }
      } else {
        created = await communityApi.createReview(draft.kind, mountainId, targetSpot?.targetId ?? draft.targetId, targetSpot?.targetType, {
          hikeRecordId: Number(draft.completedHikeId), content: draft.content.trim(),
          rating: draft.kind === 'course' ? draft.rating : undefined,
          ...environmentMetadata,
        })
      }
    } catch (error) {
      setRegistrationError(error instanceof CommunityApiError && error.status === 409 && !spotToCreate
        ? { title: '이미 작성한 후기예요', body: duplicateReviewMessage(draft.kind) }
        : { title: '등록하지 못했어요', body: '네트워크 연결을 확인한 후 다시 시도해 주세요.' })
      setSubmitting(false)
      return
    }

    const finishRegistration = (uploaded: Awaited<ReturnType<typeof communityApi.uploadPhotos>>) => {
      draft.photos.forEach(photo => URL.revokeObjectURL(photo.previewUrl))
      const savedTarget = createdSpot?.id ?? targetSpot?.id ?? String(created.targetId)
      const saved = { ...toReview(created), targetId: savedTarget, photos: uploaded.map(photo => photo.url),
        environment: created.environment ?? undefined }
      setReviews(current => [saved, ...current])
      if (createdSpot) {
        const savedSpot = { ...createdSpot, baselinePhotos: uploaded.length, photos: uploaded.map(photo => photo.url) }
        mapSpotCache.current.clear()
        setMapSpots(current => [...current.filter(item => item.id !== savedSpot.id), savedSpot])
        setSpots(current => [...current.filter(item => item.id !== savedSpot.id), savedSpot])
        setVotes(current => ({ ...current, [savedSpot.id]: { yes: 0, no: 0, viewer: null } }))
        setDetailSpotId(savedSpot.id)
      }
      if (draft.kind === 'mountain') setMountainSummary(current => {
        const previousCount = current?.reviewCount ?? 0
        return { reviewCount: previousCount + 1,
          averageRating: current?.averageRating ?? null,
          photoCount: (current?.photoCount ?? 0) + uploaded.length }
      })
      setErrors({})
      if (onSpotRegistered && draft.kind === 'spot') { onSpotRegistered(); return }
      const detail: CommunityScreen = draft.kind === 'mountain' ? 'mountainDetail' : draft.kind === 'spot' ? 'spotDetail' : 'courseDetail'
      if (targetSpot) focusSpot(targetSpot.id)
      if (createdSpot) focusSpot(createdSpot.id)
      if (draft.kind === 'course') setDetailCourseId(draft.targetId)
      resetSheet()
      setScreens(['mountainSelect', 'map', detail])
      if (created.environment?.weatherStatus === 'PENDING') {
        setPendingEnvironment({ kind: draft.kind, reviewId: created.reviewId, mountainId,
          targetId: String(created.targetId), targetType: targetSpot?.targetType ?? createdSpot?.targetType })
      }
      notify(uploaded.length > 0 ? '후기와 사진을 등록했습니다.' : '후기를 등록했습니다.')
      setSubmitting(false)
    }

    const upload = async () => {
      const photoTarget = draft.kind === 'mountain' ? 'MOUNTAIN_REVIEW'
        : draft.kind === 'course' ? 'COURSE_REVIEW' : 'SPOT_REVIEW'
      try {
        const uploaded = await communityApi.uploadPhotos(photoTarget, created.reviewId, draft.photos)
        setRegistrationError(null)
        finishRegistration(uploaded)
      } catch (error) {
        setRegistrationError({ title: '사진을 올리지 못했어요', body: error instanceof CommunityApiError
          ? error.message : '사진 등록 중 문제가 발생했습니다. 다시 시도해 주세요.', dismiss: () => finishRegistration([]), retry: () => {
          setRegistrationError(null)
          setSubmitting(true)
          void upload()
        } })
        setSubmitting(false)
      }
    }
    await upload()
  }
  const castVote = async (choice: 'yes' | 'no') => {
    if (!selectedSpot || readOnly) return
    try {
      const currentVote = votes[selectedSpot.id]?.viewer
      const result = currentVote === choice
        ? await communityApi.cancelVote(mountainId, selectedSpot.targetType, selectedSpot.targetId)
        : await communityApi.vote(mountainId, selectedSpot.targetType, selectedSpot.targetId, choice)
      const next: SpotVote = { yes: result.yesVotes, no: result.noVotes,
        viewer: normalizeVote(result.viewerVote) }
      mapSpotCache.current.clear()
      setVotes(current => ({ ...current, [selectedSpot.id]: next }))
      setSpots(current => current.map(spot => spot.id === selectedSpot.id ? { ...spot, status: result.status } : spot))
      notify(result.targetType === 'USER_SPOT' && result.status === 'HIDDEN'
        ? '부정 평가가 3건이 되어 이 스팟을 지도에서 숨겼어요.' : '평가를 반영했어요.')
    } catch (error) {
      notify(error instanceof Error ? error.message : '평가를 반영하지 못했습니다.')
    }
  }
  const mapMarkers: CommunityMapMarker[] = [
    { id: mountain.id, name: mountain.name, coordinate: mountain.position as Coordinate, kind: 'mountain' as const },
    ...(mapCategory === 'all' || mapCategory === 'spot' ? filteredSpots.map(spot => ({ id: spot.id, name: spot.name, coordinate: spot.coordinate, kind: 'spot' as const, spotType: spot.type, targetType: spot.targetType,
      animationKey: mapCategory === 'spot' ? spotTypeFilter : undefined })) : []),
    ...(mapCategory === 'all' || mapCategory === 'course'
      ? visibleCourseTargets.map(course => ({ id: course.id, name: course.name, coordinate: courseCenter(course),
        kind: 'course' as const, color: communityCourseColor(course.id) })) : []),
  ]
  const activeTab = originTab && (screen === 'review' || screen === 'spotPicker' || screen === 'newSpot') ? originTab : 'community'
  function handleBottomNavigation(destination: BottomDestination) {
    if (destination === originTab && activeTab === originTab) {
      onExit?.()
      return
    }
    if (destination === 'community') {
      if ((originTab || spotRegistrationMode === 'active') && onNavigateOutside) {
        onNavigateOutside('community')
        return
      }
      setScreens(['mountainSelect'])
      setMountainId('')
      setMountainFocus(null)
      setMapCategory('all')
      setMapFocusCategory('all')
      setSpotTypeFilter('all')
      setSpotFocusCenter(null)
      setMapBounds(null)
      setReviewKindPickerOpen(false)
      resetSheet()
      return
    }
    if (onNavigateOutside) onNavigateOutside(destination)
    else notify('다른 탭과의 연결은 별도 라우팅 작업에서 진행합니다.')
  }
  const title = screen === 'mountainSelect' ? '산 선택' : screen === 'map' ? '커뮤니티 지도'
    : screen === 'mountainDetail' ? `${mountain.name} 후기` : screen === 'spotDetail' ? '스팟 상세' : screen === 'mountainReviewList' || screen === 'spotReviewList' || screen === 'courseReviewList' ? '후기 목록'
      : screen === 'courseDetail' ? '코스 상세' : screen === 'review' ? `${draft.kind === 'mountain' ? '산' : draft.kind === 'spot' ? '스팟' : '코스'} 후기 작성`
        : screen === 'spotPicker' || screen === 'newSpot' ? '스팟 후기 작성'
          : screen === 'photoAlbum' ? '사진첩' : screen === 'photoReview' ? '사진 후기' : ''
  const mountainReviewContent = communityLoading
    ? <CommunityRowsSkeleton count={2} />
    : mountainReviewTotal === 0
    ? <EmptyState showIcon={false} title="아직 등록된 후기가 없어요" description="이 산의 첫 후기를 남겨보세요." className="community-mountain-empty" />
    : <>
      {mountainPhotoTotal > 0 && <div className="community-detail-photos">{mountainGalleryPhotos.length > 0 && <CommunityPhotoStrip kindLabel="산" photos={mountainGalleryPhotos}
        totalCount={mountainPhotoTotal} endRef={photoStripEnd} onViewAll={() => openGallery('mountain')} onOpen={id => openGalleryPhoto('mountain', id)} />}{renderPhotoStatus()}</div>}
      <div className="community-review-heading"><strong>방문자 후기</strong></div>
      <ReviewCarousel type="mountain" reviews={mountainReviews} loading={communityLoading}
        onReviewClick={() => move('mountainReviewList')} onViewAll={() => move('mountainReviewList')} />
    </>
  const mountainHeaderScore = mountainReviewTotal > 0 && <span className="community-detail-score">
    <span>★ {mountainRating?.toFixed(1) ?? '0.0'}</span><small>후기 {mountainReviewTotal}</small>
  </span>
  const courseHeaderScore = <span className="community-detail-score community-course-detail-score">
    <span>{courseRating !== undefined ? `★ ${courseRating.toFixed(1)}` : '평점 없음'}</span>
    <span className="community-course-detail-score__separator" aria-hidden="true">·</span>
    <span className="community-course-detail-score__distance">{selectedCourse.distanceKm} km</span>
    <small>후기 {Math.max(selectedCourse.baselineReviews, courseReviews.length)}</small>
  </span>
  const spotHeaderScore = selectedSpot && <span className="community-detail-score community-spot-detail-score">
    <small>후기 {Math.max(selectedSpot.baselineReviews, selectedSpotReviews.length)}</small>
  </span>
  return <main ref={rootRef} className="community-page" aria-label={title}>
    <TopBar title={title} showLeading={screen !== 'mountainSelect' || Boolean(onExit)} showAction={false} onBack={back} className="community-page__topbar" />

    {screen === 'mountainSelect' && <>
      <CommunityMap className="community-page__map community-page__map--select" showRoute={false} center={MOUNTAIN_SELECT_CENTER} focusTarget={mountainFocus ?? undefined} zoom={MOUNTAIN_SELECT_ZOOM}
        markers={mountains.map(item => ({ id: item.id, name: item.name, kind: 'mountain', coordinate: item.position as Coordinate, selected: mountainId === item.id }))}
        onMarkerSelect={marker => selectMountain(marker.id)} />
      <BottomSheet title="커뮤니티에서 볼 산을 선택해주세요" showClose={false}
        style={sheetStyle}
        handleProps={handleProps} bodyHidden={false}
        className={`community-page__sheet community-page__sheet--select${sheetPeek ? ' community-page__sheet--peek' : ''}`} content={<div className="community-mountain-chips">{mountains.map(item =>
          <Chip key={item.id} label={item.name} selected={mountainId === item.id} onClick={() => selectMountain(item.id)} />)}</div>}
        showFooter footer={<Button fullWidth label="선택 완료" disabled={!mountainId} onClick={confirmMountainSelection} />} />
    </>}

    {(screen === 'map' || isDetail) && <CommunityMap
      className={`community-page__map ${screen === 'map' ? `community-page__map--main${inlineMountainDetail ? ' community-page__map--mountain-focus' : ''}` : `community-page__map--detail community-page__map--detail-${screen === 'mountainDetail' ? 'mountain' : screen === 'spotDetail' ? 'spot' : 'course'}`}`}
      mountainId={terrainMountainId}
      showMountainFlag={screen !== 'courseDetail'}
      showMountainLabel={screen === 'mountainDetail' || (screen === 'map' && mapCategory === 'mountain')}
      center={mountain.position as Coordinate}
      zoom={MAIN_MAP_ZOOM}
      focusTarget={screen === 'map' ? mapFocus : screen === 'mountainDetail' ? mountainDetailFocus : screen === 'spotDetail' ? detailSpotFocus ?? undefined
        : screen === 'courseDetail' ? courseDetailFocus : undefined}
      showRoute={showAllCourseRoutes ? allCourseRoutes.some(route => route.coordinates.length > 1)
        : screen === 'courseDetail' && selectedCourse.coordinates.length > 1}
      overviewMarker={{ id: mountain.id, name: mountain.name, coordinate: mountain.position as Coordinate, kind: 'mountain' }}
      highlightedRoute={screen === 'courseDetail' ? selectedCourse.coordinates : undefined}
      highlightedRouteColor={screen === 'courseDetail' ? selectedCourseColor : undefined}
      highlightedRoutes={showAllCourseRoutes ? allCourseRoutes : undefined}
      fitCourseRoutes3D={screen === 'map' && mapCategory === 'course'}
      cameraLayoutReady={screen !== 'courseDetail' || sheetDetailReady}
      cameraKey={screen === 'courseDetail' ? selectedCourse.id : undefined}
      onViewportChange={screen === 'map' || screen === 'spotDetail' || screen === 'courseDetail' ? reportMapBounds : undefined}
      courseSpotsOnly={screen === 'courseDetail' ? courseSpotsOnly : undefined}
      onCourseSpotsOnlyChange={screen === 'courseDetail' ? setCourseSpotsOnly : undefined}
      markers={screen === 'map' ? mapMarkers : screen === 'mountainDetail'
        ? [{ id: mountain.id, name: mountain.name, kind: 'mountain', coordinate: mountain.position as Coordinate }]
          : screen === 'spotDetail' ? visibleSpots.map(spot => ({ id: spot.id, name: spot.name, kind: 'spot' as const,
          coordinate: spot.coordinate, spotType: spot.type, targetType: spot.targetType, selected: spot.id === selectedSpot?.id }))
          : screen === 'courseDetail' ? [
            ...visibleMapSpots.map(spot => ({ id: spot.id, name: spot.name, kind: 'spot' as const,
              coordinate: spot.coordinate, spotType: spot.type, targetType: spot.targetType })),
            ...(selectedCourse.coordinates.length > 0 ? [{ id: `course-destination:${selectedCourse.id}`, name: selectedCourse.name,
              kind: 'course-destination' as const, coordinate: selectedCourse.coordinates[selectedCourse.coordinates.length - 1], color: selectedCourseColor }] : []),
          ] : []}
      onMarkerSelect={screen === 'spotDetail' ? marker => focusSpot(marker.id) : screen === 'courseDetail' ? marker => {
        if (marker.kind === 'spot') showDetail('spot', marker.id)
      } : screen === 'map' ? marker => {
        if (marker.kind === 'mountain') showDetail('mountain', marker.id)
        else if (marker.kind === 'course') showDetail('course', marker.id)
        else showDetail('spot', marker.id)
      } : undefined}>
      {screen === 'map' && <div className="community-map-filters" role="group" aria-label="지도와 후기 목록 유형 필터">
        {(['all', 'mountain', 'course', 'spot'] as const).map(category => <Chip key={category} selected={mapCategory === category}
          aria-controls="community-map-results" onClick={() => changeMapCategory(category)}
          label={category === 'all' ? '전체' : category === 'spot' ? '스팟' : category === 'course' ? '코스' : '산'} />)}
      </div>}
    </CommunityMap>}

    {screen === 'map' && <>
      {inlineMountainDetail ? <BottomSheet title={mountain.name} showClose={false}
        style={sheetStyle}
        className={`community-page__sheet community-page__sheet--detail community-page__sheet--detail-mountain community-page__sheet--detail-level-${sheetLevel}${sheetPeek ? ' community-page__sheet--peek' : ''}`}
        headerAction={mountainHeaderScore}
        handleProps={handleProps} bodyHidden={hideSheetBody}
        content={<div id="community-map-results">{mountainReviewContent}</div>}
        showFooter={!readOnly} footer={<Button fullWidth label="후기 등록" onClick={() => registerReview(() => beginReview('mountain', mountainId))} />} />
        : <BottomSheet title={mapCategory === 'spot' ? '스팟 사진·후기' : mapCategory === 'course' ? '코스 후기' : mapCategory === 'all' ? '전체 후기' : '지도에서 후기 보기'} headerAction={<ReviewEligibilityInfo />} showClose={false} style={sheetStyle} className={`community-page__sheet community-page__sheet--map${mapCategory === 'spot' ? ' community-page__sheet--map-spot' : ''}${sheetPeek ? ' community-page__sheet--peek' : ''}`}
        handleProps={handleProps} bodyHidden={hideSheetBody}
        contentHeader={mapCategory === 'spot' && <div className="community-spot-filter"><SpotTypeDropdown value={spotTypeFilter} onChange={changeSpotTypeFilter} /></div>}
        content={<div id="community-map-results" className="community-map-results" aria-live="polite">
          {(mapCategory === 'all' || mapCategory === 'mountain') && <section className="community-map-section" aria-label="산 평점과 후기">
            <h3>산 평점·후기</h3>
            {communityLoading ? <CommunityRowsSkeleton count={1} /> : <button type="button" className="community-preview-row" onClick={() => showDetail('mountain', mountain.id)}>
              {mountainPreviewPhoto ? <img className="community-preview-row__photo" src={mountainPreviewPhoto} alt="" loading="lazy" />
                : <span className="community-preview-row__photo-placeholder" aria-hidden="true"><Icon name="Photo" size={24} /></span>}
              <span className="community-preview-row__text"><strong>{mountain.name}</strong>
                <small>{mountainReviewTotal === 0
                  ? '후기 0'
                  : `★ ${mountainRating?.toFixed(1) ?? '0.0'} · 후기 ${mountainReviewTotal}`}</small></span>
              <Icon name="ChevronRight" size={18} />
            </button>}
          </section>}
          {(mapCategory === 'all' || mapCategory === 'course') && <section className="community-map-section" aria-label="코스 후기">
          {mapCategory === 'all' && <h3>코스 후기 ({visibleCourseTargets.length}개)</h3>}
          {communityLoading ? <CommunityRowsSkeleton /> : visibleCourseTargets.length > 0 ? visibleCourseTargets.map(course => {
            return <button key={course.id} type="button" className="community-preview-row" onClick={() => showDetail('course', course.id)}>
              {course.representativePhotoUrl ? <img className="community-preview-row__photo" src={course.representativePhotoUrl} alt="" loading="lazy" />
                : <span className="community-preview-row__photo-placeholder" aria-hidden="true"><Icon name="Photo" size={24} /></span>}
              <span className="community-preview-row__text"><span className="community-preview-row__heading">
                <span className="community-course-color" style={{ backgroundColor: communityCourseColor(course.id) }} aria-hidden="true" />
                <strong>{course.name}</strong></span>
                <small>{course.averageRating !== undefined ? `★ ${course.averageRating.toFixed(1)} · ` : '평점 없음 · '}{course.distanceKm} km · 후기 {course.baselineReviews}</small></span><Icon name="ChevronRight" size={18} /></button>
          })
            : <EmptyReviewPreview mountainName={mountain.name} kind="course" />}
          </section>}
          {(mapCategory === 'all' || mapCategory === 'spot') && <section className="community-map-section" aria-label="스팟 사진과 후기">
            {mapCategory === 'all' && <h3>스팟 사진·후기</h3>}
          {spotListLoading && visibleListedSpots.length === 0 && <CommunityRowsSkeleton />}
          {!spotListLoading && !spotListError && visibleListedSpots.length === 0 && <EmptyReviewPreview mountainName={mountain.name} kind="spot"
            message={spotTypeFilter !== 'all' && mapCategory === 'spot' ? '선택한 종류의 스팟이 없어요' : undefined} />}
          {(mapCategory === 'all' ? visibleListedSpots.slice(0, 5) : visibleListedSpots).map(spot => <div key={spot.id} className="community-spot-preview"><button type="button" className="community-preview-row" onClick={() => showDetail('spot', spot.id)}>
            {spot.photos[0] ?? currentReviews('spot', spot.id).flatMap(review => review.photos)[0]
              ? <img className="community-preview-row__photo" src={spot.photos[0] ?? currentReviews('spot', spot.id).flatMap(review => review.photos)[0]} alt="" loading="lazy" />
              : <span className="community-preview-row__photo-placeholder" aria-hidden="true"><Icon name="Photo" size={24} /></span>}
            <span className="community-preview-row__text"><strong>{spot.name}</strong>
              <small>후기 {Math.max(spot.baselineReviews, currentReviews('spot', spot.id).length)}</small></span><Icon name="ChevronRight" size={18} /></button>
          </div>)}
          {mapCategory === 'spot' && <div ref={spotListEnd} role="status">{spotListLoading ? '스팟을 불러오는 중…' : ''}</div>}
          {spotListError && <button type="button" className="community-inline-link" onClick={() => {
            if (spotListCursor) setSpotListNextRetry(current => current + 1)
            else setSpotListFirstRetry(current => current + 1)
          }}>스팟 목록 다시 불러오기</button>}
          </section>}
        </div>}
        showFooter={!readOnly} footer={<Button fullWidth label="후기 등록" onClick={() => registerReview(() => {
          if (mapCategory === 'all') setReviewKindPickerOpen(true)
          else void startMapReview(mapCategory)
        })} />} />}
      {reviewKindPickerOpen && <div className="community-review-kind-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) setReviewKindPickerOpen(false) }}>
        <section ref={reviewPickerRef} className="community-review-kind-dialog" role="dialog" aria-modal="true" aria-labelledby="community-review-kind-title"
          onKeyDown={event => {
            if (event.key === 'Escape') { setReviewKindPickerOpen(false); event.stopPropagation() }
            if (event.key !== 'Tab') return
            const buttons = reviewPickerRef.current?.querySelectorAll<HTMLButtonElement>('button')
            if (!buttons?.length) return
            if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons[buttons.length - 1].focus() }
            else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) { event.preventDefault(); buttons[0].focus() }
          }}>
          <h2 id="community-review-kind-title">어떤 후기를 남길까요?</h2>
          <p>후기 유형을 선택해 주세요.</p>
          {(['mountain', 'course', 'spot'] as const).map(kind => <button type="button" key={kind} onClick={() => void startMapReview(kind)}>
            {kind === 'mountain' ? '산 평점·후기' : kind === 'spot' ? '스팟 사진·후기' : '코스 후기'} <Icon name="ChevronRight" size={18} />
          </button>)}
          <button type="button" className="community-review-kind-dialog__cancel" onClick={() => setReviewKindPickerOpen(false)}>취소</button>
        </section>
      </div>}
    </>}

    {isDetail && <>
      <BottomSheet showClose={false} className={`community-page__sheet community-page__sheet--detail community-page__sheet--detail-${screen === 'mountainDetail' ? 'mountain' : screen === 'spotDetail' ? 'spot' : 'course'} community-page__sheet--detail-level-${sheetLevel}${sheetPeek ? ' community-page__sheet--peek' : ''}${sheetCollapsed ? ' community-page__sheet--collapsed' : ''}`}
        style={sheetStyle}
        handleProps={handleProps} bodyHidden={hideSheetBody}
        title={screen === 'mountainDetail' ? mountain.name : screen === 'spotDetail' ? selectedSpot?.name ?? '스팟' : selectedCourse.name}
        headerAction={screen === 'mountainDetail' ? mountainHeaderScore : screen === 'spotDetail' ? spotHeaderScore : screen === 'courseDetail' ? courseHeaderScore : undefined}
        content={screen === 'mountainDetail' ? mountainReviewContent : screen === 'spotDetail' ? spotDetailFailure
          ? <div role="alert">{spotDetailFailure}<Button onClick={() => setSpotDetailRetry(value => value + 1)}>다시 조회</Button></div>
          : !selectedSpot ? <p role="status">스팟 상세를 불러오는 중이에요.</p> : (isSpotHidden(votes[selectedSpot.id]) ?
          <><EmptyState showIcon={false} title="이 스팟은 현재 숨겨져 있어요." description="부정 평가가 기준에 도달해 지도와 목록에 표시되지 않습니다. 내 평가를 취소하거나 변경하면 다시 표시될 수 있어요." />
            {votes[selectedSpot.id]?.viewer && <section className="community-vote"><h3>내 평가 변경</h3><div><button type="button" disabled={readOnly} aria-pressed={votes[selectedSpot.id]?.viewer === 'yes'} onClick={() => castVote('yes')}>맞는 정보예요 <span>{votes[selectedSpot.id]?.yes ?? 0}</span></button><button type="button" disabled={readOnly} aria-pressed={votes[selectedSpot.id]?.viewer === 'no'} onClick={() => castVote('no')}>맞지 않아요 <span>{votes[selectedSpot.id]?.no ?? 0}</span></button></div></section>}</> : <>
            <div className="community-detail-photos">{spotGalleryPhotos.length > 0 && <CommunityPhotoStrip kindLabel="스팟" photos={spotGalleryPhotos}
              totalCount={selectedSpot.baselinePhotos} endRef={photoStripEnd} onViewAll={() => openGallery('spot')} onOpen={id => openGalleryPhoto('spot', id)} />}{renderPhotoStatus()}
              {spotGalleryPhotos.length === 0 && !spotPhotosLoading && !photoPage.error && <p className="community-gallery-empty">아직 등록된 사진이 없어요.</p>}</div>
            <div className="community-review-heading"><strong>방문자 후기</strong></div>
            <ReviewCarousel type="spot" reviews={selectedSpotReviews} loading={spotPhotosLoading}
              onReviewClick={() => move('spotReviewList')} onViewAll={() => move('spotReviewList')} />
            <section className="community-vote"><h3>이 스팟 정보가 맞나요?</h3><p>다른 사용자가 위치와 종류를 확인하는 데 도움이 돼요.</p>
              <div><button type="button" disabled={readOnly} aria-pressed={votes[selectedSpot.id]?.viewer === 'yes'} onClick={() => castVote('yes')}>맞는 정보예요 <span>{votes[selectedSpot.id]?.yes ?? 0}</span></button>
                <button type="button" disabled={readOnly} aria-pressed={votes[selectedSpot.id]?.viewer === 'no'} onClick={() => castVote('no')}>맞지 않아요 <span>{votes[selectedSpot.id]?.no ?? 0}</span></button></div>
          </section>
          </>) : <>
          <div className="community-detail-photos">{courseGalleryPhotos.length > 0 && <CommunityPhotoStrip kindLabel="코스" photos={courseGalleryPhotos}
            totalCount={selectedCourse.baselinePhotos} endRef={photoStripEnd} onViewAll={() => openGallery('course')} onOpen={id => openGalleryPhoto('course', id)} />}{renderPhotoStatus()}
            {courseGalleryPhotos.length === 0 && !photoPage.loading && !photoPage.error
              && <p className="community-gallery-empty">아직 등록된 사진이 없어요.</p>}</div>
          <div className="community-review-heading"><strong>방문자 후기</strong></div>
          <ReviewCarousel type="course" reviews={courseReviews} loading={photoPage.loading}
            onReviewClick={() => move('courseReviewList')} onViewAll={() => move('courseReviewList')} />
        </>}
        showFooter={!readOnly && !(screen === 'spotDetail' && (!selectedSpot || !!spotDetailFailure || isSpotHidden(votes[selectedSpot.id])))}
        footer={<Button fullWidth label="후기 등록" onClick={() => registerReview(() => {
          if (screen === 'mountainDetail') beginReview('mountain', mountainId)
          else if (screen === 'spotDetail' && selectedSpot) beginReview('spot', selectedSpot.id)
          else beginReview('course', selectedCourse.id)
        })} />} />
    </>}

    {screen === 'photoAlbum' && <CommunityPhotoAlbum photos={galleryPhotos} title={galleryTitle}
      loading={photoPage.loading && galleryPhotos.length === 0} onOpen={id => openGalleryPhoto(galleryKind, id)}>
      {photoPage.hasNext && <div ref={photoAlbumEnd} className="community-gallery-album__end" role="status">{photoPage.loading ? '사진을 더 불러오는 중…' : ''}</div>}
      {renderPhotoStatus(false)}
    </CommunityPhotoAlbum>}
    {screen === 'spotReviewList' && selectedSpot && <section className="community-gallery-page community-review-list-page" aria-label={`${selectedSpot.name} 후기 목록`}>
      <h2>{selectedSpot.name} 후기</h2>
      {reviewList.key === reviewListKey && (fullReviews.length > 0 || !reviewList.loading) && <ReviewQuotes reviews={fullReviews}
        photos={fullReviewPhotos} onPhotoOpen={setLightboxPhotoId} />}
      {fullReviewStatus}
    </section>}
    {screen === 'mountainReviewList' && <section className="community-gallery-page community-review-list-page" aria-label={`${mountain.name} 후기 목록`}>
      <h2>{mountain.name} 후기</h2>
      {reviewList.key === reviewListKey && (fullReviews.length > 0 || !reviewList.loading) && <ReviewQuotes reviews={fullReviews}
        photos={fullReviewPhotos} onPhotoOpen={setLightboxPhotoId} />}
      {fullReviewStatus}
    </section>}
    {screen === 'courseReviewList' && <section className="community-gallery-page community-review-list-page" aria-label={`${selectedCourse.name} 후기 목록`}>
      <h2>{selectedCourse.name} 후기</h2>
      {reviewList.key === reviewListKey && (fullReviews.length > 0 || !reviewList.loading) && <ReviewQuotes reviews={fullReviews} showRating
        photos={fullReviewPhotos} onPhotoOpen={setLightboxPhotoId} />}
      {fullReviewStatus}
    </section>}
    {screen === 'photoReview' && selectedGalleryPhoto && <CommunityPhotoReview key={galleryPhotoId} photo={selectedGalleryPhoto}
      detail={photoDetail?.id === galleryPhotoId ? photoDetail.photo : null}
      showDetailSkeleton={delayedPhotoDetailId === galleryPhotoId && photoDetail?.id === galleryPhotoId && !photoDetail.photo && !photoDetail.error}
      detailError={photoDetail?.id === galleryPhotoId && photoDetail.error}
      onRetry={() => setPhotoDetailRetry(current => current + 1)}
      kind={galleryKind} index={selectedGalleryIndex} total={galleryPhotos.length}
      onPrevious={() => setGalleryPhotoId(galleryPhotos[selectedGalleryIndex - 1].id)}
      onNext={() => setGalleryPhotoId(galleryPhotos[selectedGalleryIndex + 1].id)} />}

    {lightboxPhoto?.src && <ModalLayer className="community-photo-lightbox" onDismiss={() => setLightboxPhotoId(null)}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft') { event.preventDefault(); changeLightboxPhoto(-1) }
        if (event.key === 'ArrowRight') { event.preventDefault(); changeLightboxPhoto(1) }
      }}>
      <div className="community-photo-lightbox__dialog" role="dialog" aria-modal="true" aria-label="후기 사진 크게 보기">
        <button type="button" className="community-photo-lightbox__close" aria-label="사진 닫기" onClick={() => setLightboxPhotoId(null)}><Icon name="Close" size={24} color="currentColor" /></button>
        <img src={lightboxPhoto.src} alt="확대한 후기 사진" />
        {lightboxReviewPhotos.length > 1 && <>
          <button type="button" className="community-photo-lightbox__nav community-photo-lightbox__nav--previous" aria-label="이전 사진"
            disabled={lightboxPhotoIndex <= 0} onClick={() => changeLightboxPhoto(-1)}><Icon name="Back" size={24} color="currentColor" /></button>
          <span className="community-photo-lightbox__count" aria-live="polite">{lightboxPhotoIndex + 1} / {lightboxReviewPhotos.length}</span>
          <button type="button" className="community-photo-lightbox__nav community-photo-lightbox__nav--next" aria-label="다음 사진"
            disabled={lightboxPhotoIndex >= lightboxReviewPhotos.length - 1} onClick={() => changeLightboxPhoto(1)}><Icon name="ChevronRight" size={24} color="currentColor" /></button>
        </>}
      </div>
    </ModalLayer>}

    {screen === 'review' && <ReviewForm draft={draft} mountainName={mountain.name} spot={draftSpot} errors={errors}
      fixedHikeId={initialHikeRecordId}
      fixedHikeMountainName={initialHikeMountainName} fixedHikeCourseName={initialHikeCourseName}
      fixedHikeLoading={!initialHikeCourseName && (communityLoading || !mountainId)}
      canSubmit={!submitting && reviewEligibleCourses.length > 0 && (draft.kind !== 'course' || reviewEligibleCourses.some(hike => hike.courseId === draft.targetId && hike.id === draft.completedHikeId))}
      eligibleCourses={reviewEligibleCourses}
      onChange={updateDraft} onError={notify} onChooseSpot={() => { setSpotHikeId(draft.completedHikeId ?? ''); setPickerSpotId(draft.targetId || null); move('spotPicker') }}
      onNewSpot={() => move('newSpot')} onSubmit={submitReview} />}

    {(screen === 'newSpot' || screen === 'spotPicker') && <SpotRegistration spots={registrationSpots} votes={votes} mountainId={mountainId} mountainName={mountain.name} mountainCenter={mountain.position as Coordinate}
      initialCoordinate={spotRegistrationMode === 'active' || spotHikeId === String(activeHike?.hikeRecordId)
        ? activeHike?.currentPosition : undefined}
      draft={draft} selectedSpotId={pickerSpotId} preselectedSpot={spots.find(spot => spot.id === pickerSpotId)}
      eligibilityStatus={spotEligibility.status} eligibilityMessage={spotEligibility.message}
      alreadyReviewed={spotEligibility.alreadyReviewed ?? false}
      submitting={submitting} errors={errors} onDraftChange={updateDraft}
      onSelectSpot={selectRegistrationSpot} onSelectNew={selectNewSpotPosition}
      onSubmitExisting={() => { void submitReview() }}
      terrainMountainId={terrainMountainId} routeCoordinates={registrationCourse?.coordinates} mode={spotRegistrationMode}
      mapDataKey={registrationSpotKey} mapDataReady={registrationCourse
        ? registrationSpotPage.key === registrationSpotKey
        : !spotHikeId && spotHikesLookup?.mountainId === mountainId && spotHikesLookup.status === 'loaded'}
      onViewportChange={reportMapBounds}
      recentCourses={spotRegistrationCourses} selectedHikeId={spotHikeId} onCourseSelect={selectRegistrationCourse}
      animateCourseOptions={!courseOptionsAnimated.current} onCourseOptionsAnimationStart={() => { courseOptionsAnimated.current = true }} onError={notify}
      fixedHikeId={initialHikeRecordId} fixedHikeMountainName={initialHikeMountainName} fixedHikeCourseName={initialHikeCourseName}
      recentCoursesStatus={spotHikesLookup?.mountainId === mountainId ? spotHikesLookup.status : 'loading'}
      onCreate={async (spot, distinct, clientRequestId) => {
        await submitReview({ name: spot.name, type: spot.type, coordinate: spot.coordinate, distinct, clientRequestId })
      }} />}

    {registrationError && <ModalLayer className="community-registration-error" onDismiss={() => {
      const dismiss = registrationError.dismiss
      setRegistrationError(null)
      dismiss?.()
    }}>
      <ConfirmDialog title={registrationError.title} body={registrationError.body} showCancel={false}
        confirmLabel={registrationError.retry ? '다시 시도' : '확인'}
        onClose={() => {
          const dismiss = registrationError.dismiss
          setRegistrationError(null)
          dismiss?.()
        }}
        onConfirm={() => registrationError.retry ? registrationError.retry() : setRegistrationError(null)} />
    </ModalLayer>}

    <BottomNavigation active={activeTab} onNavigate={handleBottomNavigation} className="community-page__nav" />
    {toast && <Toast key={toast.id} message={toast.message} className="community-page__toast" />}
  </main>
}
