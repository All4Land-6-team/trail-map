import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../../components/common/Button'
import { Field } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { MultilineField } from '../../../components/review/MultilineField'
import { ConfirmDialog, ModalLayer } from '../../../components/overlay'
import { SpotTypeSelector } from '../../../components/review/SpotTypeSelector'
import { spotTypeOptions } from '../../../constants/community'
import type { CommunitySpot, Coordinate, ReviewDraft, SpotType, SpotVote } from '../../../types/community'
import { isSpotHidden, nearbySpotCandidates, spotCourseDistanceWarning } from '../../../utils/community'
import { formatCourseDistance } from '../../../utils/hikeTracking'
import { CommunityMap, type CommunityMapMarker } from './CommunityMap'
import { PhotoField } from './PhotoField'
import { FixedHikeCard } from './FixedHikeCard'

type Props = {
  spots: readonly CommunitySpot[]
  votes: Record<string, SpotVote>
  mountainId: string
  mountainName: string
  mountainCenter: Coordinate
  initialCoordinate?: Coordinate
  draft: ReviewDraft
  selectedSpotId: string | null
  preselectedSpot?: CommunitySpot
  eligibilityStatus: 'idle' | 'loading' | 'eligible' | 'ineligible'
  eligibilityMessage: string
  alreadyReviewed: boolean
  submitting: boolean
  errors: Record<string, string>
  onDraftChange: (patch: Partial<ReviewDraft>) => void
  onSelectSpot: (spot: CommunitySpot) => void
  onSelectNew: () => void
  onSubmitExisting: () => void
  terrainMountainId?: string
  routeCoordinates?: Coordinate[]
  mapDataKey: string
  mapDataReady: boolean
  onViewportChange?: (bounds: { west: number; south: number; east: number; north: number }) => void
  mode: 'active' | 'postHike'
  recentCourses: readonly SpotRegistrationCourse[]
  fixedHikeId?: string
  fixedHikeMountainName?: string
  fixedHikeCourseName?: string
  recentCoursesStatus: 'loading' | 'loaded' | 'error'
  selectedHikeId?: string
  onCourseSelect: (hikeRecordId: string) => void
  animateCourseOptions?: boolean
  onCourseOptionsAnimationStart?: () => void
  onError: (message: string) => void
  onCreate: (spot: Omit<CommunitySpot, 'id' | 'targetId' | 'targetType' | 'baselinePhotos' | 'baselineReviews' | 'photos'>, distinct: boolean, clientRequestId: string) => Promise<void>
}

export type SpotRegistrationCourse = {
  hikeRecordId: string
  courseId: string
  name: string
  finishedAt: string
  coordinates: Coordinate[]
  isActive?: boolean
}

type LocationState = 'idle' | 'loading' | 'ready' | 'unavailable'

function SpotCourseInfo({ hasActiveCourse = false }: { hasActiveCourse?: boolean }) {
  return <span className="community-course-options__info">
    <button type="button" aria-label="스팟 후기 작성 조건" aria-describedby="community-spot-review-rule">
      <span aria-hidden="true">!</span>
    </button>
    <span id="community-spot-review-rule" role="tooltip" className="community-course-options__tooltip">
      {hasActiveCourse ? '등산 중인 코스와 최근 24시간 안에 완료한 코스가 표시됩니다.'
        : '최근 24시간 안에 완료한 코스만 표시됩니다.'}
    </span>
  </span>
}

export function SpotRegistration({ spots, votes, mountainId, mountainName, mountainCenter, initialCoordinate, draft, selectedSpotId, preselectedSpot,
  eligibilityStatus, eligibilityMessage, alreadyReviewed, submitting, errors, onDraftChange, onSelectSpot, onSelectNew, onSubmitExisting,
  terrainMountainId, routeCoordinates, mapDataKey, mapDataReady, mode, recentCourses, fixedHikeId, fixedHikeMountainName, fixedHikeCourseName,
  recentCoursesStatus, selectedHikeId, onCourseSelect, animateCourseOptions, onCourseOptionsAnimationStart, onError, onCreate,
  onViewportChange }: Props) {
  const initialSelection = initialCoordinate
  const activeSelection = mode === 'active' || recentCourses.some(course => course.isActive && course.hikeRecordId === selectedHikeId)
  const activeCourse = recentCourses.find(course => course.isActive)
  const [animateCourses] = useState(animateCourseOptions)
  const [mapReady, setMapReady] = useState(false)
  const showMap = useCallback(() => setMapReady(true), [])
  const [displayedMap, setDisplayedMap] = useState<{ key: string; spots: readonly CommunitySpot[]; route?: Coordinate[] } | null>(
    mapDataReady ? { key: mapDataKey, spots, route: routeCoordinates } : null,
  )
  const [overlayVisible, setOverlayVisible] = useState(true)
  const [mapShown, setMapShown] = useState(false)
  useEffect(() => {
    if (!mapDataReady) return
    if (!displayedMap || displayedMap.key === mapDataKey) {
      setDisplayedMap({ key: mapDataKey, spots, route: routeCoordinates })
      return
    }
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      setDisplayedMap({ key: mapDataKey, spots, route: routeCoordinates })
      return
    }
    setOverlayVisible(false)
    const timer = window.setTimeout(() => {
      setDisplayedMap({ key: mapDataKey, spots, route: routeCoordinates })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [mapDataKey, mapDataReady, spots, routeCoordinates, displayedMap?.key])
  useEffect(() => {
    if (!overlayVisible && displayedMap?.key === mapDataKey) {
      const frame = window.requestAnimationFrame(() => setOverlayVisible(true))
      return () => window.cancelAnimationFrame(frame)
    }
  }, [displayedMap?.key, mapDataKey, overlayVisible])
  useEffect(() => {
    if (!mapReady || !displayedMap || mapShown) return
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => setMapShown(true))
    })
    return () => { window.cancelAnimationFrame(firstFrame); window.cancelAnimationFrame(secondFrame) }
  }, [mapReady, displayedMap, mapShown])
  const [coordinate, setCoordinate] = useState<Coordinate | null>(initialSelection ?? null)
  const [selection, setSelection] = useState<'existing' | 'new' | null>(selectedSpotId ? 'existing' : initialSelection ? 'new' : null)
  const [currentPosition, setCurrentPosition] = useState<Coordinate | null>(initialCoordinate ?? null)
  const [locationState, setLocationState] = useState<LocationState>(initialCoordinate ? 'ready' : 'idle')
  const [locationFocus, setLocationFocus] = useState<{ coordinate: Coordinate; request: number; zoom: number; resetZoom: boolean } | null>(
    mode === 'active' && initialSelection ? { coordinate: initialSelection, request: 1, zoom: 16, resetZoom: true } : null,
  )
  const [type, setType] = useState<SpotType | undefined>()
  const [name, setName] = useState('')
  const [distinct, setDistinct] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [creating, setCreating] = useState(false)
  const [courseDistanceWarning, setCourseDistanceWarning] = useState<number | null>(null)
  const clientRequestId = useRef({ signature: '', value: crypto.randomUUID() })
  const previousHikeId = useRef(selectedHikeId)
  useLayoutEffect(() => {
    if (mode !== 'postHike' || previousHikeId.current === selectedHikeId) return
    previousHikeId.current = selectedHikeId
    const nextPosition = activeSelection ? initialCoordinate ?? null : null
    setCoordinate(nextPosition)
    setSelection(nextPosition ? 'new' : null)
    setCurrentPosition(nextPosition)
    setLocationState(nextPosition ? 'ready' : 'idle')
    setLocationFocus(null)
    setType(undefined)
    setName('')
    setDistinct(false)
    setSubmitted(false)
    setCourseDistanceWarning(null)
  }, [mode, selectedHikeId, activeSelection, initialCoordinate])
  const mountainSpots = useMemo(() => {
    const visible = spots.filter(spot => spot.mountainId === mountainId)
    return preselectedSpot?.id === selectedSpotId && !visible.some(spot => spot.id === selectedSpotId)
      ? [...visible, preselectedSpot] : visible
  }, [spots, mountainId, preselectedSpot, selectedSpotId])
  const selectedSpot = mountainSpots.find(spot => spot.id === selectedSpotId)
  const fixedCourse = recentCourses.find(course => course.hikeRecordId === fixedHikeId)
  const candidates = useMemo(() => coordinate && type ? nearbySpotCandidates(mountainSpots, coordinate, type, votes) : [], [mountainSpots, coordinate, type, votes])
  const selectedCurrentPosition = coordinate && currentPosition
    && Math.abs(coordinate[0] - currentPosition[0]) < 0.000000001
    && Math.abs(coordinate[1] - currentPosition[1]) < 0.000000001
  const markers: CommunityMapMarker[] = [
    ...(displayedMap?.spots ?? []).filter(spot => !isSpotHidden(votes[spot.id])).map(spot => ({ id: spot.id, name: spot.name, kind: 'spot' as const,
      coordinate: spot.coordinate, spotType: spot.type, targetType: spot.targetType, selected: selection === 'existing' && selectedSpotId === spot.id })),
    ...(currentPosition ? [{ id: 'current-position', name: '현재 위치', kind: 'current-location' as const, coordinate: currentPosition }] : []),
    ...(selection === 'new' && coordinate && !selectedCurrentPosition ? [{ id: 'new-position', name: '선택한 위치', kind: 'point' as const, coordinate, shortLabel: '✓' }] : []),
  ]
  useEffect(() => {
    if (initialCoordinate) setCurrentPosition(initialCoordinate)
  }, [initialCoordinate?.[0], initialCoordinate?.[1]])
  const locate = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationState('unavailable')
      return
    }
    setLocationState('loading')
    navigator.geolocation.getCurrentPosition(position => {
      const current: Coordinate = [position.coords.longitude, position.coords.latitude]
      setCurrentPosition(current)
      setCoordinate(current)
      setSelection('new')
      onSelectNew()
      setDistinct(false)
      setLocationFocus(previous => ({ coordinate: current, request: (previous?.request ?? 0) + 1, zoom: 16, resetZoom: true }))
      setLocationState('ready')
    }, () => setLocationState('unavailable'), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 })
  }, [onSelectNew])

  const chooseExisting = (spot: CommunitySpot) => {
    setSelection('existing')
    onSelectSpot(spot)
  }

  async function submitSpot(coordinate: Coordinate, type: SpotType) {
    if (creating) return
    const signature = [coordinate.join(','), type, name.trim(), distinct, selectedHikeId].join('|')
    if (clientRequestId.current.signature !== signature) {
      clientRequestId.current = { signature, value: crypto.randomUUID() }
    }
    setCourseDistanceWarning(null)
    setCreating(true)
    try {
      await onCreate({ name: name.trim(), type, coordinate, mountainId, seedQuote: undefined }, distinct, clientRequestId.current.value)
    } catch (error) {
      onError(error instanceof Error ? error.message : '스팟을 등록하지 못했습니다.')
    } finally {
      setCreating(false)
    }
  }

  async function createSpot() {
    setSubmitted(true)
    if (!coordinate || !type || !name.trim()) {
      onError('위치, 스팟 종류, 이름을 모두 입력해 주세요.')
      return
    }
    if (candidates.length && !distinct) {
      onError('근처에 비슷한 스팟이 있어요. 기존 스팟을 선택하거나 다른 장소임을 확인해 주세요.')
      return
    }
    const selectedRoute = activeSelection && mode === 'active' ? routeCoordinates
      : recentCourses.find(course => course.hikeRecordId === selectedHikeId)?.coordinates
    const warningDistance = selectedRoute ? spotCourseDistanceWarning(selectedRoute, coordinate) : null
    if (warningDistance !== null) {
      setCourseDistanceWarning(warningDistance)
      return
    }
    await submitSpot(coordinate, type)
  }
  return <>
    <div className="community-form-layout community-register">
      <div className="community-form-layout__scroll">
        <h2>스팟 후기</h2>
        {fixedHikeId && <FixedHikeCard mountainName={fixedHikeMountainName ?? mountainName}
          courseName={fixedCourse?.name ?? fixedHikeCourseName} loading={recentCoursesStatus === 'loading' && !fixedCourse && !fixedHikeCourseName} />}
        {mode === 'postHike' && !fixedHikeId && (recentCourses.length > 0 || recentCoursesStatus === 'loading') && <fieldset
          className={`community-course-options community-register__courses${animateCourses ? ' community-register__courses--enter' : ''}`}
          onAnimationStart={event => { if (event.animationName === 'community-course-option-enter') onCourseOptionsAnimationStart?.() }}>
        <legend className="community-field-label community-course-options__legend">최근에 다녀온 코스 <SpotCourseInfo hasActiveCourse={Boolean(activeCourse)} /></legend>
        {recentCourses.map(course => <label key={course.hikeRecordId} className="community-course-option">
          <input type="radio" name="spot-course" checked={course.hikeRecordId === selectedHikeId}
            onChange={() => onCourseSelect(course.hikeRecordId)} />
          <span className="community-course-option__indicator" aria-hidden="true" />
          <span className="community-course-option__copy"><strong>{course.name}</strong>
            <small>{course.isActive ? '등산 중'
              : `${new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(course.finishedAt))} 완료`}</small></span>
        </label>)}
        {recentCoursesStatus === 'loading' && <div className="community-course-option community-course-option--skeleton" role="status" aria-label="최근에 다녀온 코스를 불러오는 중이에요">
          <span className="community-course-option__indicator" />
          <span className="community-course-option__copy"><span /><span /></span>
        </div>}
        </fieldset>}
        <div className={`community-register__map${mapShown ? '' : ' community-register__map--loading'}`} aria-busy={!mapShown}>
        <CommunityMap markers={markers} mountainId={terrainMountainId} center={mountainCenter} zoom={14} onMapLoaded={showMap}
        className="community-page__map--select" focusTarget={locationFocus ?? undefined} overlayVisible={overlayVisible}
        showRoute={(displayedMap?.route?.length ?? 0) > 1} highlightedRoute={displayedMap?.route}
        fitHighlightedRoute={!locationFocus}
        onViewportChange={onViewportChange}
        ariaLabel="스팟 또는 새 위치 선택" onMarkerSelect={marker => {
          if (marker.kind !== 'spot') return
          const spot = mountainSpots.find(item => item.id === marker.id)
          if (spot) chooseExisting(spot)
        }} onMapSelect={point => { setCoordinate(point); setSelection('new'); setDistinct(false); onSelectNew() }} />
        </div>
        <div className={`community-register__location${selection && !activeSelection ? ' community-register__location--hidden' : ''}`}
          aria-hidden={Boolean(selection && !activeSelection)}>
        <span>{!activeSelection ? '지도에서 다른 스팟이나 새 위치를 선택해 주세요.'
          : selection === 'existing' ? selectedSpot ? `선택한 스팟 · ${selectedSpot.name}` : '스팟을 선택해 주세요.'
          : !selection ? '지도에서 다른 스팟이나 새 위치를 선택해 주세요.'
          : locationState === 'loading' ? '현재 위치를 확인하고 있어요.'
          : locationState === 'unavailable' && activeSelection ? '현재 위치를 받지 못해 등산 중인 코스를 보여드려요.'
            : coordinate ? `선택한 위치 · ${type ? spotTypeOptions.find(option => option.value === type)?.label : '종류를 선택해 주세요'}`
              : '지도를 눌러 위치를 선택해 주세요.'}</span>
        {activeSelection && <button type="button" disabled={locationState === 'loading'} onClick={locate}>현재 위치로 이동</button>}
        </div>
        {!selectedHikeId && (mode === 'active' || recentCoursesStatus !== 'loading') && <p className="community-register__eligibility" role="status">
          {mode === 'active' ? '진행 중인 산행 기록을 확인할 수 없어요.'
            : recentCoursesStatus === 'error' ? '최근 산행 정보를 불러오지 못했어요.' : '최근 24시간 안에 완료한 산행이 없어요.'}
        </p>}
        {selection === 'existing' && eligibilityStatus === 'loading' && <span className="community-register__sr-only" role="status">후기 작성 가능 여부를 확인하고 있어요.</span>}
        {selection === 'existing' && eligibilityStatus === 'ineligible' && <div className="community-register__notice" role="status">
          <span className="community-register__notice-icon" aria-hidden="true"><Icon name="Check" size={18} /></span>
          <div><strong>{alreadyReviewed ? '이미 후기를 남긴 스팟이에요' : '이 스팟에는 후기를 남길 수 없어요'}</strong>
            <p>{alreadyReviewed ? '이 산행에서는 같은 스팟에 후기를 한 번만 남길 수 있어요.' : eligibilityMessage}</p>
            {alreadyReviewed && <button type="button" onClick={() => { setSelection(null); onSelectNew() }}>다른 스팟 선택</button>}
          </div>
        </div>}
        {selection === 'new' && <>
        {submitted && !coordinate && <p className="community-field-error" role="alert">지도에서 위치를 선택해 주세요.</p>}
        <span className="community-field-label">스팟 종류</span>
        <SpotTypeSelector options={spotTypeOptions.map(option => ({ ...option, icon: <Icon name={option.icon} size={22} /> }))}
          value={type} onChange={value => { setType(value as SpotType); setDistinct(false) }} />
        {submitted && !type && <p className="community-field-error" role="alert">스팟 종류를 선택해 주세요.</p>}
        <div className="community-register__name"><Field label="스팟 이름" placeholder="예: 백운대 전망 바위" showIcon={false}
          value={name} maxLength={40} onChange={event => setName(event.target.value)}
          state={submitted && !name.trim() ? 'error' : undefined} helper="스팟 이름을 입력해 주세요." /></div>
        {coordinate && type && candidates.length > 0 && <section className="community-duplicates" aria-live="polite">
        <h3>주변 중복 스팟 확인</h3>
          {candidates.map(({ spot, meters }) => <div key={spot.id} className="community-duplicate-card">
            <span className="community-duplicate-card__photo">{spot.photos[0] ? <img src={spot.photos[0]} alt={`${spot.name} 사진`} /> : <Icon name="Photo" size={22} aria-label="등록된 사진 없음" />}</span>
            <div><strong>{spot.name}</strong><small>약 {Math.round(meters)}m · {spotTypeOptions.find(option => option.value === spot.type)?.label}</small>
              <small>위치 {spot.coordinate[1].toFixed(5)}, {spot.coordinate[0].toFixed(5)}</small></div>
            <Button size="compact" label="기존 스팟 선택" onClick={() => chooseExisting(spot)} />
          </div>)}
          <label className="community-register__distinct"><input type="checkbox" checked={distinct} onChange={event => setDistinct(event.target.checked)} />위 후보와 다른 장소예요</label>
        </section>}
        </>}
        {(selection === 'new' || selection === 'existing' && eligibilityStatus === 'eligible') && <div className={selection === 'existing' ? 'community-register__existing-content' : undefined}><div className="community-form-section">
          <span className="community-field-label">후기 내용</span>
          <MultilineField id="community-review-content" value={draft.content} maxLength={1000}
            onChange={event => onDraftChange({ content: event.target.value })}
            placeholder="이 스팟에서 본 것을 적어주세요" />
          {errors.content && <p className="community-field-error" role="alert">{errors.content}</p>}
        </div>
        <PhotoField photos={draft.photos} onChange={photos => onDraftChange({ photos })} onError={onError} /></div>}
      </div>
      <div className="community-form-layout__action community-register__action"><Button fullWidth
        label={submitting || creating ? '등록 중' : selection === 'new' ? '스팟과 후기 등록' : '후기 게시'}
        data-checking={selection === 'existing' && eligibilityStatus === 'loading' ? '' : undefined}
        disabled={submitting || creating || !selection || !selectedHikeId || selection === 'existing' && eligibilityStatus !== 'eligible'}
        onClick={selection === 'new' ? createSpot : onSubmitExisting} /></div>
    </div>
    {courseDistanceWarning !== null && coordinate && type && <ModalLayer className="community-course-distance-warning" onDismiss={() => setCourseDistanceWarning(null)}>
      <ConfirmDialog title="코스에서 떨어진 위치예요"
        body={`${activeSelection ? '진행 중인 코스에서' : '선택한 코스에서'} 약 ${formatCourseDistance(courseDistanceWarning)} 떨어져 있어요. 이 위치가 맞나요?`}
        cancelLabel="위치 다시 확인" confirmLabel="이 위치로 계속"
        onCancel={() => setCourseDistanceWarning(null)} onConfirm={() => void submitSpot(coordinate, type)} confirmDisabled={creating} />
    </ModalLayer>}
  </>
}
