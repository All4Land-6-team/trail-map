import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Marker, MercatorCoordinate, type CameraOptions, type LngLatBoundsLike, type MapLibreMap } from 'maplibre-gl'
import BaseMap, { type MapRoute } from '../../../components/map/BaseMap'
import { CurrentLocationMarker, MapAction, MapCompassAction, MapLayerAction, MountainMarker, SpotMarker, supportsTerrain, type MapDimension, type TerrainStatus } from '../../../components/map'
import mountainFlag from '../../../assets/icons/mountain-flag.svg'
import { Icon } from '../../../components/common/Icon'
import type { CommunitySpotTargetType, Coordinate, SpotType } from '../../../types/community'
import { groupCommunityMapPoints } from './communityMapClusters'
import { communityRouteBearing, communityRouteBounds, communityRouteCameraAdjustment } from './communityRouteCamera'
import { communityMarkerMode } from './communityMapZoom'

export type CommunityMapBounds = { west: number; south: number; east: number; north: number }

export type CommunityMapMarker = {
  id: string
  name: string
  label?: string
  kind: 'mountain' | 'spot' | 'course' | 'course-destination' | 'point' | 'current-location'
  coordinate: Coordinate
  spotType?: SpotType
  targetType?: CommunitySpotTargetType
  animationKey?: string
  selected?: boolean
  shortLabel?: string
  color?: string
}

export type CommunityMapRoute = {
  id: string
  color: string
  coordinates: Coordinate[]
  selected?: boolean
}

type Props = {
  markers?: readonly CommunityMapMarker[]
  overviewMarker?: CommunityMapMarker
  mountainId?: string
  center?: Coordinate
  focusTarget?: { coordinate: Coordinate; request: number; zoom?: number; resetZoom?: boolean; resetOrientation?: boolean; verticalOffset?: number }
  zoom?: number
  showRoute?: boolean
  showMountainFlag?: boolean
  showMountainLabel?: boolean
  highlightedRoute?: Coordinate[]
  fitHighlightedRoute?: boolean
  highlightedRouteColor?: string
  highlightedRoutes?: readonly CommunityMapRoute[]
  fitCourseRoutes3D?: boolean
  cameraLayoutReady?: boolean
  cameraKey?: string
  onMarkerSelect?: (marker: CommunityMapMarker) => void
  onMapSelect?: (coordinate: Coordinate) => void
  onViewportChange?: (bounds: CommunityMapBounds) => void
  onMapLoaded?: () => void
  overlayVisible?: boolean
  courseSpotsOnly?: boolean
  onCourseSpotsOnlyChange?: (value: boolean) => void
  children?: ReactNode
  className?: string
  ariaLabel?: string
}

const EMPTY_ROUTES: readonly MapRoute[] = []
const DEFAULT_CENTER: Coordinate = [126.977, 37.659]
const MAIN_MAP_3D_PITCH = 50
const COURSE_CONTROL_CLEARANCE = 104
const COURSE_CAMERA_CACHE_VERSION = 3
const DETAIL_COURSE_3D_ZOOM_BOOST = 0.65
const MARKER_CLUSTER_DISTANCE = 45
const INDIVIDUAL_OVERLAP_DISTANCE = 20
const OVERLAP_RELEASE_ZOOM = 16
const CLUSTER_CHOICE_ZOOM = OVERLAP_RELEASE_ZOOM - 0.5
const CLUSTER_CHOICE_MIN_ZOOM = CLUSTER_CHOICE_ZOOM

type ProjectedMarker = { marker: CommunityMapMarker; x: number; y: number; mapX: number; mapY: number }
type ClusterChoiceState = { key: string; markers: CommunityMapMarker[]; align: 'left' | 'right' }
type MarkerPlacement = { key: string; group: ProjectedMarker[]; coordinate: Coordinate; offset: [number, number]; element: HTMLDivElement }

const markerIdentity = (marker: CommunityMapMarker) => `${marker.kind}:${marker.id}`
const clusterIdentity = (group: readonly ProjectedMarker[]) => group.map(item =>
  `${markerIdentity(item.marker)}:${item.marker.animationKey ?? ''}`).sort().join('|')

function groupNearbyMarkers(markers: readonly ProjectedMarker[], distance: number, useMapDistance = false) {
  return groupCommunityMapPoints([...markers]
    .filter(({ marker }) => marker.kind !== 'mountain' && marker.kind !== 'current-location' && marker.kind !== 'course-destination')
    .sort((left, right) => markerIdentity(left.marker).localeCompare(markerIdentity(right.marker)))
    .map(item => ({ value: item, x: useMapDistance ? item.mapX : item.x, y: useMapDistance ? item.mapY : item.y })), distance)
    .map(group => group.map(point => point.value))
}

function layoutMountainLabels(mountains: readonly ProjectedMarker[], width: number) {
  const rows = mountains.map(({ marker, x, y }) => ({ key: markerIdentity(marker), x, y, offset: 0, left: x > width - 92 }))
    .sort((a, b) => a.y - b.y)
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    for (let previous = 0; previous < index; previous++) {
      const other = rows[previous]
      const labelY = other.y + other.offset
      if (Math.abs(row.x - other.x) < 100 && row.y + row.offset - labelY < 36) {
        row.offset = labelY + 36 - row.y
      }
    }
  }
  return new Map(rows.map(({ key, offset, left }) => [key, { offset, left }]))
}

function visibleMapArea(map: MapLibreMap) {
  const mapRect = map.getContainer().getBoundingClientRect()
  const page = map.getContainer().closest('.community-page')
  const sheetTop = page?.querySelector('.community-page__sheet')?.getBoundingClientRect().top ?? mapRect.bottom
  const topBarBottom = page?.querySelector('.community-page__topbar')?.getBoundingClientRect().bottom ?? mapRect.top
  const filterBottom = page?.querySelector('.community-map-filters')?.getBoundingClientRect().bottom ?? topBarBottom
  const visibleTop = Math.max(0, Math.max(topBarBottom, filterBottom) - mapRect.top)
  const visibleBottom = Math.min(mapRect.height, sheetTop - mapRect.top)
  return { visibleTop, visibleBottom, visibleCenter: (visibleTop + Math.max(visibleTop, visibleBottom)) / 2, mapHeight: mapRect.height }
}

export function CommunityMap({ markers = [], overviewMarker, mountainId, center = DEFAULT_CENTER, focusTarget, zoom = 14, showRoute = true, showMountainFlag = false, showMountainLabel = true,
  highlightedRoute, fitHighlightedRoute = false, fitCourseRoutes3D = false, cameraLayoutReady = true, cameraKey, highlightedRouteColor, highlightedRoutes, onMarkerSelect, onMapSelect, onViewportChange, onMapLoaded, overlayVisible = true, courseSpotsOnly, onCourseSpotsOnlyChange, children, className, ariaLabel = '커뮤니티 예시 지도' }: Props) {
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [projected, setProjected] = useState<ProjectedMarker[]>([])
  const [markerMode, setMarkerMode] = useState(() => communityMarkerMode(zoom))
  const [clusterChoice, setClusterChoice] = useState<ClusterChoiceState | null>(null)
  const clusterChoicesRef = useRef<HTMLDivElement>(null)
  const [mapUnavailable, setMapUnavailable] = useState(false)
  const [mapRetry, setMapRetry] = useState(0)
  const [dimension, setDimension] = useState<MapDimension>('2D')
  const [terrainStatus, setTerrainStatus] = useState<TerrainStatus>('idle')
  const [settledCourse3DKey, setSettledCourse3DKey] = useState('')
  const mapLibreMarkers = useRef<Map<string, Marker>>(new Map())
  const markerEnterTimers = useRef<Map<string, number>>(new Map())
  const markerExitTimers = useRef<Map<string, number>>(new Map())
  const [markerElements] = useState(() => new Map<string, HTMLDivElement>())
  const retainedPlacements = useRef(new Map<string, MarkerPlacement>())
  const [, refreshMarkers] = useState(0)
  const isMainMap = className?.includes('community-page__map--main') ?? false
  const isMountainSelection = className?.includes('community-page__map--select') ?? false
  const courseDetailDimension = className?.includes('community-page__map--detail-course') ? dimension : null
  const showCourseSpotsToggle = courseDetailDimension !== null && courseSpotsOnly !== undefined
  // 스팟 상세도 메인 지도에서 고른 2D/3D를 이어받으므로 같은 전환 버튼을 둔다.
  const supportsDimensionToggle = isMainMap || courseDetailDimension !== null
    || (className?.includes('community-page__map--detail-spot') ?? false)
  // 산 상세(○○ 후기)도 2D/3D 전환 버튼을 둔다. 카메라 기울기는 지형 모드가 직접 맞춘다(terrainCameraManaged 아님).
  const showDimensionToggle = supportsDimensionToggle || (className?.includes('community-page__map--detail-mountain') ?? false)
  const showMapLayers = isMainMap || (className?.includes('community-page__map--detail') ?? false)
  const wasMainMap = useRef(isMainMap)
  const mainMapViewport = useRef<{ center: Coordinate; zoom: number; bearing: number; pitch: number } | null>(null)
  const courseDetailCameras = useRef<{ key: string; width: number; height: number;
    modes: Partial<Record<MapDimension, CameraOptions>> } | null>(null)
  const terrainEnabled = supportsTerrain(mountainId ?? overviewMarker?.id)
  useEffect(() => {
    if (!map || !showMapLayers) return
    const root = map.getContainer().closest<HTMLElement>('.community-map')
    const page = root?.closest('.community-page')
    if (!root || !page) return
    const sheet = page.querySelector<HTMLElement>('.community-page__sheet')
    if (!sheet) return
    const position = () => root.style.setProperty('--community-map-bottom-inset',
      `${Math.max(0, root.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top)}px`)
    const resize = new ResizeObserver(position)
    resize.observe(root)
    resize.observe(sheet)
    const changes = new MutationObserver(position)
    changes.observe(sheet, { attributes: true, attributeFilter: ['style', 'class'] })
    position()
    return () => { resize.disconnect(); changes.disconnect(); root.style.removeProperty('--community-map-bottom-inset') }
  }, [map, showMapLayers, className])
  const courseCameraKey = `${COURSE_CAMERA_CACHE_VERSION}:${cameraKey ?? highlightedRoute?.map(coordinate => coordinate.join(',')).join(';') ?? ''}`
  const onReady = useCallback((instance: MapLibreMap | null) => { setMap(instance); if (instance) setMapUnavailable(false) }, [])
  const markerSignature = [...markers, ...(overviewMarker ? [overviewMarker] : [])]
    .map(marker => `${markerIdentity(marker)}:${marker.coordinate.join(',')}:${marker.selected}:${marker.animationKey ?? ''}`).join('|')
  // MapLibre 객체는 화면별로 유지하고 이동/크기 변경 때만 핀 좌표를 다시 계산한다.
  const markerSnapshot = useMemo(() => markers, [markerSignature]) // eslint-disable-line react-hooks/exhaustive-deps
  const overviewSnapshot = useMemo(() => overviewMarker, [markerSignature]) // eslint-disable-line react-hooks/exhaustive-deps
  const routes = useMemo<readonly MapRoute[]>(() => {
    if (!showRoute) return EMPTY_ROUTES
    const targets = highlightedRoutes ?? (highlightedRoute ? [{ id: 'selected', color: highlightedRouteColor ?? '#19765b', coordinates: highlightedRoute }] : [])
    const selectedRouteOnly = highlightedRoutes === undefined
    const hasSelectedRoute = highlightedRoutes?.some(route => route.selected) ?? false
    return targets
      .filter(route => route.coordinates.length > 1)
      .map(route => ({ id: `community-course-${route.id}`, color: route.color, coordinates: route.coordinates,
        opacity: selectedRouteOnly || !hasSelectedRoute || route.selected ? 1 : 0.3, outlineColor: '#ffffff',
        outlineWidth: selectedRouteOnly || route.selected ? 8 : 5, width: selectedRouteOnly || route.selected ? 5 : 3 }))
  }, [showRoute, highlightedRoute, highlightedRouteColor, highlightedRoutes])
  useEffect(() => {
    if (!map || !isMountainSelection || !map.isStyleLoaded()) return
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : overlayVisible ? 110 : 80
    routes.forEach(route => {
      const sourceId = `course-route-${route.id}`
      for (const layerId of [sourceId, `${sourceId}-outline`]) {
        if (!map.getLayer(layerId)) continue
        map.setPaintProperty(layerId, 'line-opacity-transition', { duration })
        map.setPaintProperty(layerId, 'line-opacity', overlayVisible ? route.opacity ?? 0.95 : 0)
      }
    })
  }, [map, isMountainSelection, overlayVisible, routes])

  useEffect(() => {
    if (!map) return
    const update = () => {
      const currentZoom = map.getZoom()
      const mode = communityMarkerMode(currentZoom)
      if (isMainMap) setMarkerMode(mode)
      if (isMainMap && (currentZoom < CLUSTER_CHOICE_MIN_ZOOM || currentZoom >= OVERLAP_RELEASE_ZOOM)) setClusterChoice(null)
      const visibleMarkers = isMainMap && mode === 'overview'
        ? overviewSnapshot ? [overviewSnapshot] : markerSnapshot.filter(marker => marker.kind === 'mountain')
        : markerSnapshot
      const worldSize = 512 * 2 ** currentZoom
      setProjected(visibleMarkers.map(marker => {
        const point = map.project(marker.coordinate)
        const mapPoint = MercatorCoordinate.fromLngLat(marker.coordinate)
        return { marker, x: point.x, y: point.y, mapX: mapPoint.x * worldSize, mapY: mapPoint.y * worldSize }
      }))
    }
    const observer = new ResizeObserver(() => { map.resize(); update() })
    observer.observe(map.getContainer())
    map.on(isMountainSelection ? 'move' : 'moveend', update)
    map.on('resize', update)
    update()
    return () => {
      observer.disconnect()
      map.off(isMountainSelection ? 'move' : 'moveend', update)
      map.off('resize', update)
    }
  }, [map, markerSnapshot, overviewSnapshot, isMainMap, isMountainSelection])

  useEffect(() => {
    if (!map) return
    // 한 번이라도 불러왔으면 실패로 보지 않는다. 3D 지형을 켜는 동안에는 isStyleLoaded()가 잠깐 false가 된다.
    let loaded = map.isStyleLoaded()
    const onLoad = () => { loaded = true; setMapUnavailable(false); onMapLoaded?.() }
    if (map.loaded()) onLoad()
    const timer = window.setTimeout(() => { if (!loaded && !map.isStyleLoaded()) { setMapUnavailable(true); onMapLoaded?.() } }, 8000)
    map.on('load', onLoad)
    return () => { window.clearTimeout(timer); map.off('load', onLoad) }
  }, [map, onMapLoaded])

  useEffect(() => {
    if (!map || !className?.includes('community-page__map')) return
    // 시트는 지도 위 오버레이이므로 시트의 높이로 카메라 중심을 옮기지 않는다.
    map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 })
  }, [map, className])

  useEffect(() => {
    if (!map || terrainEnabled) return
    const pitch = supportsDimensionToggle && dimension === '3D' ? MAIN_MAP_3D_PITCH : 0
    if (map.getPitch() === pitch) return
    map.easeTo({ pitch, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350 })
  }, [map, supportsDimensionToggle, dimension, terrainEnabled])

  useEffect(() => {
    if (!map || courseDetailDimension !== '3D' || !cameraLayoutReady || !terrainEnabled || terrainStatus !== 'ready') return
    const key = `${courseCameraKey}:${map.getContainer().clientWidth}:${map.getContainer().clientHeight}`
    const settle = () => setSettledCourse3DKey(key)
    map.once('idle', settle)
    map.triggerRepaint()
    return () => { map.off('idle', settle) }
  }, [map, courseCameraKey, courseDetailDimension, cameraLayoutReady, terrainEnabled, terrainStatus])

  useEffect(() => {
    if (!map || !fitHighlightedRoute) return
    const coordinates = highlightedRoutes?.flatMap(route => route.coordinates) ?? highlightedRoute ?? []
    if (coordinates.length < 2) return
    const longitudes = coordinates.map(([longitude]) => longitude)
    const latitudes = coordinates.map(([, latitude]) => latitude)
    map.fitBounds([[Math.min(...longitudes), Math.min(...latitudes)], [Math.max(...longitudes), Math.max(...latitudes)]], {
      padding: { top: 44, right: 38, bottom: 52, left: 38 },
      maxZoom: 16,
      duration: 0,
    })
  }, [map, fitHighlightedRoute, highlightedRoute, highlightedRoutes])

  const spotDetail3D = className?.includes('community-page__map--detail-spot') && dimension === '3D'
  const spotDetailTerrainReady = spotDetail3D && terrainStatus === 'ready'
  useEffect(() => {
    if (!map || !focusTarget || !(className?.includes('community-page__map--picker') || className?.includes('community-page__map--select') || className?.includes('community-page__map--main') || className?.includes('community-page__map--detail-mountain') || className?.includes('community-page__map--detail-spot') || className?.includes('community-page__map--detail-course'))) return
    const leavingMainMap = !isMainMap && wasMainMap.current
    const returningToMainMap = isMainMap && !wasMainMap.current
    if (leavingMainMap) {
      const center = map.getCenter()
      mainMapViewport.current = { center: [center.lng, center.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
    }
    wasMainMap.current = isMainMap
    if (returningToMainMap && mainMapViewport.current) {
      map.easeTo({ ...mainMapViewport.current,
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350 })
      return
    }
    if (!cameraLayoutReady) return
    const { visibleTop, visibleBottom, visibleCenter, mapHeight } = visibleMapArea(map)
    if (courseDetailDimension !== null && highlightedRoute) {
      const width = map.getContainer().clientWidth
      let saved = courseDetailCameras.current
      if (!saved || saved.key !== courseCameraKey || saved.width !== width || saved.height !== mapHeight) {
        saved = { key: courseCameraKey, width, height: mapHeight, modes: {} }
        courseDetailCameras.current = saved
      }
      const camera = saved.modes[courseDetailDimension]
      if (camera) {
        map.easeTo({ ...camera,
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550 })
        return
      }
    }
    const detailCourse3D = courseDetailDimension === '3D' && highlightedRoute && highlightedRoute.length > 1
    const filterCourse3D = fitCourseRoutes3D && dimension === '3D' && highlightedRoutes?.length
    const terrainKey = `${courseCameraKey}:${map.getContainer().clientWidth}:${map.getContainer().clientHeight}`
    if (detailCourse3D && terrainEnabled && terrainStatus !== 'error' && settledCourse3DKey !== terrainKey) return
    if (detailCourse3D || filterCourse3D) {
      if (terrainEnabled && terrainStatus !== 'ready' && terrainStatus !== 'error') return
      const coordinates = detailCourse3D ? highlightedRoute : highlightedRoutes!.flatMap(route => route.coordinates)
      const bounds = communityRouteBounds(coordinates)
      if (bounds) {
        const padding = { top: visibleTop + 30, right: COURSE_CONTROL_CLEARANCE,
          bottom: Math.max(30, mapHeight - visibleBottom + 30), left: 30 }
        const bearing = detailCourse3D ? communityRouteBearing(highlightedRoute) : 0
        const camera = map.cameraForBounds(bounds, { padding, bearing, maxZoom: 15 })
        if (camera) {
          const initialCamera = {
            center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
            elevation: map.getCenterElevation(),
          }
          map.jumpTo({ ...camera, bearing, pitch: MAIN_MAP_3D_PITCH })
          const viewport = { top: visibleTop + 28,
            right: map.getContainer().clientWidth - COURSE_CONTROL_CLEARANCE,
            bottom: visibleBottom - 32, left: 30 }
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const adjustment = communityRouteCameraAdjustment(coordinates.map(coordinate => map.project(coordinate)), viewport)
            if (!adjustment) break
            map.jumpTo({ zoom: Math.max(map.getMinZoom(), Math.min(15, map.getZoom() + adjustment.zoomDelta)) })
            const centered = communityRouteCameraAdjustment(coordinates.map(coordinate => map.project(coordinate)), viewport)
            if (centered) map.panBy(centered.offset, { duration: 0 })
          }
          const remainingAdjustment = communityRouteCameraAdjustment(coordinates.map(coordinate => map.project(coordinate)), viewport)
          if (detailCourse3D && remainingAdjustment?.zoomDelta && remainingAdjustment.zoomDelta > 0) {
            map.jumpTo({ zoom: Math.min(map.getMaxZoom(), map.getZoom()
              + Math.min(DETAIL_COURSE_3D_ZOOM_BOOST, remainingAdjustment.zoomDelta)) })
            const centered = communityRouteCameraAdjustment(coordinates.map(coordinate => map.project(coordinate)), viewport)
            if (centered) map.panBy(centered.offset, { duration: 0 })
          }
          const fittedCamera = {
            center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
            elevation: map.getCenterElevation(),
          }
          if (detailCourse3D && courseDetailCameras.current) courseDetailCameras.current.modes['3D'] = fittedCamera
          map.jumpTo(initialCamera)
          map.easeTo({ ...fittedCamera,
            duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650 })
          return
        }
      }
    }
    if (className.includes('community-page__map--detail-course') && highlightedRoute && highlightedRoute.length > 1) {
      const bounds: LngLatBoundsLike = communityRouteBounds(highlightedRoute)!
      const padding = { top: visibleTop + 24, right: COURSE_CONTROL_CLEARANCE,
        bottom: Math.max(24, mapHeight - visibleBottom + 24), left: 24 }
      const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 550
      const camera = map.cameraForBounds(bounds, { padding, bearing: 0, maxZoom: 16 })
      if (camera) {
        const fittedCamera = { ...camera, bearing: 0, pitch: 0 }
        if (courseDetailCameras.current) courseDetailCameras.current.modes['2D'] = fittedCamera
        map.easeTo({ ...fittedCamera, duration })
      }
      return
    }
    const focusY = className.includes('community-page__map--detail-mountain') || className.includes('community-page__map--mountain-focus')
      ? Math.max(visibleTop + 76, Math.min(visibleCenter + 4, visibleTop + 80)) + (focusTarget.verticalOffset ?? 0)
      : visibleCenter + (focusTarget.verticalOffset ?? 0)
    const targetZoom = focusTarget.zoom === undefined ? map.getZoom() : focusTarget.resetZoom
      ? focusTarget.zoom : Math.max(map.getZoom(), focusTarget.zoom)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (spotDetail3D && terrainStatus !== 'ready' && terrainStatus !== 'error') return
    if (spotDetailTerrainReady) {
      // 목표 줌의 지형 투영을 동기 계산한 뒤 원래 카메라에서 한 번만 이동한다.
      const initialCamera = {
        center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
      }
      map.easeTo({ center: focusTarget.coordinate, offset: [0, focusY - mapHeight / 2], zoom: targetZoom, duration: 0 })
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const point = map.project(focusTarget.coordinate)
        const offset: [number, number] = [point.x - map.getContainer().clientWidth / 2, point.y - focusY]
        if (Math.abs(offset[0]) < 1 && Math.abs(offset[1]) < 1) break
        map.panBy([offset[0] * 0.75, offset[1] * 0.75], { duration: 0 })
      }
      const camera = {
        center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
      }
      map.jumpTo(initialCamera)
      map.easeTo({ ...camera,
        duration: reducedMotion ? 0 : 550,
        easing: progress => 1 - (1 - progress) ** 3 })
      return
    }
    map.easeTo({ center: focusTarget.coordinate, offset: [0, focusY - mapHeight / 2],
      zoom: targetZoom,
      bearing: focusTarget.resetOrientation ? 0 : undefined,
      // 산 상세는 2D/3D 버튼을 누를 때 지형 상태가 바뀌며 이 이동이 다시 돈다. 기울기를 비워 두면 3D 기울기 이동을 끊으므로 함께 맞춘다.
      pitch: focusTarget.resetOrientation || className.includes('community-page__map--detail-mountain')
        ? dimension === '3D' ? MAIN_MAP_3D_PITCH : 0 : undefined,
      duration: reducedMotion ? 0 : 550,
      easing: progress => 1 - (1 - progress) ** 3 })
  }, [map, focusTarget, className, highlightedRoute, highlightedRoutes, fitCourseRoutes3D, cameraLayoutReady, courseCameraKey, isMainMap, courseDetailDimension, settledCourse3DKey, spotDetail3D, spotDetailTerrainReady, terrainStatus, terrainEnabled, dimension])

  useEffect(() => {
    if (!map || !onMapSelect) return
    const select = (event: { lngLat: { lng: number; lat: number } }) => onMapSelect([event.lngLat.lng, event.lngLat.lat])
    map.on('click', select)
    return () => { map.off('click', select) }
  }, [map, onMapSelect])

  useEffect(() => {
    if (!map || !onViewportChange) return
    let lastReportedCamera: { longitude: number; latitude: number; zoom: number } | null = null
    const report = () => {
      const center = map.getCenter()
      const zoom = map.getZoom()
      if (lastReportedCamera
        && Math.abs(lastReportedCamera.longitude - center.lng) < 0.000001
        && Math.abs(lastReportedCamera.latitude - center.lat) < 0.000001
        && Math.abs(lastReportedCamera.zoom - zoom) < 0.001) return
      lastReportedCamera = { longitude: center.lng, latitude: center.lat, zoom }
      const bounds = map.getBounds()
      onViewportChange({ west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() })
    }
    map.on('moveend', report)
    if (map.loaded()) report()
    else map.once('load', report)
    return () => { map.off('moveend', report); map.off('load', report) }
  }, [map, onViewportChange])

  useEffect(() => {
    if (clusterChoice) clusterChoicesRef.current?.querySelector<HTMLButtonElement>('.community-map__cluster-choice')?.focus()
  }, [clusterChoice])

  useEffect(() => {
    if (!clusterChoice) return
    const closeOnOutsidePress = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)
        || clusterChoicesRef.current?.contains(target)
        || markerElements.get(clusterChoice.key)?.contains(target)) return
      setClusterChoice(null)
    }
    document.addEventListener('pointerdown', closeOnOutsidePress)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePress)
  }, [clusterChoice, markerElements])

  const currentZoom = map?.getZoom() ?? zoom
  const markerGroups = isMainMap && markerMode !== 'overview'
    ? markerMode === 'individual' && currentZoom >= OVERLAP_RELEASE_ZOOM
      ? projected.filter(({ marker }) => marker.kind !== 'mountain' && marker.kind !== 'current-location' && marker.kind !== 'course-destination').map(item => [item])
      : groupNearbyMarkers(projected, markerMode === 'cluster' ? MARKER_CLUSTER_DISTANCE : INDIVIDUAL_OVERLAP_DISTANCE, markerMode === 'cluster')
    : projected.filter(({ marker }) => marker.kind !== 'mountain' && marker.kind !== 'current-location' && marker.kind !== 'course-destination').map(item => [item])
  const mountainMarkers = projected.filter(({ marker }) => marker.kind === 'mountain')
  const mountainLabelLayout = isMountainSelection && map
    ? layoutMountainLabels(mountainMarkers, map.getCanvas().clientWidth) : new Map<string, { offset: number; left: boolean }>()
  const destinationMarkers = projected.filter(({ marker }) => marker.kind === 'course-destination')
  const currentLocationMarkers = projected.filter(({ marker }) => marker.kind === 'current-location')
  const displayedGroups = [...mountainMarkers.map(item => [item]), ...markerGroups, ...destinationMarkers.map(item => [item]), ...currentLocationMarkers.map(item => [item])]
  displayedGroups.forEach(group => {
    const key = clusterIdentity(group)
    if (!markerElements.has(key)) markerElements.set(key, document.createElement('div'))
  })
  const markerPlacements = displayedGroups.map<MarkerPlacement>(group => {
    const key = clusterIdentity(group)
    const x = group.reduce((total, item) => total + item.x, 0) / group.length
    const y = group.reduce((total, item) => total + item.y, 0) / group.length
    const coordinate: Coordinate = group.length === 1 ? group[0].marker.coordinate : [
      group.reduce((total, item) => total + item.marker.coordinate[0], 0) / group.length,
      group.reduce((total, item) => total + item.marker.coordinate[1], 0) / group.length,
    ]
    const naturalPoint = map?.project(coordinate)
    return { key, group, coordinate, offset: group.length > 1 && naturalPoint ? [x - naturalPoint.x, y - naturalPoint.y] : [0, 0], element: markerElements.get(key)! }
  })
  const activeMarkerKeys = new Set(markerPlacements.map(placement => placement.key))
  markerPlacements.forEach(placement => retainedPlacements.current.set(placement.key, placement))
  const portalPlacements = [...markerPlacements, ...[...mapLibreMarkers.current.keys()]
    .filter(key => !activeMarkerKeys.has(key))
    .map(key => retainedPlacements.current.get(key))
    .filter((placement): placement is MarkerPlacement => Boolean(placement))]

  const visibleClusterChoice = clusterChoice && (() => {
    const selectedIds = new Set(clusterChoice.markers.map(markerIdentity))
    const remainingCluster = markerPlacements
      .filter(placement => placement.group.length > 1)
      .map(placement => ({ placement, overlap: placement.group.filter(item => selectedIds.has(markerIdentity(item.marker))).length }))
      .sort((left, right) => right.overlap - left.overlap)[0]
    return remainingCluster && remainingCluster.overlap >= 2
      ? { ...clusterChoice, key: remainingCluster.placement.key, markers: remainingCluster.placement.group.map(item => item.marker) }
      : null
  })()

  const renderMountainMarker = (marker: CommunityMapMarker) => {
    const label = mountainLabelLayout.get(markerIdentity(marker))
    return <span className={`community-map__mountain-marker${showMountainLabel ? '' : ' community-map__mountain-marker--label-hidden'}`}
      data-label-side={label?.left ? 'left' : undefined}
      style={label ? { '--community-label-offset': `${label.offset}px` } as CSSProperties : undefined}>
      {showMountainFlag && <img src={mountainFlag} alt="" aria-hidden="true" className="community-map__mountain-flag" />}
      <MountainMarker name={marker.name} variant="point" selected={marker.selected} aria-label={`${marker.name} 선택`} onClick={() => onMarkerSelect?.(marker)} />
    </span>
  }

  useEffect(() => {
    if (!map) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const liveKeys = new Set(markerPlacements.map(placement => placement.key))
    markerPlacements.forEach(({ key, coordinate, offset, element }) => {
      const exitTimer = markerExitTimers.current.get(key)
      if (exitTimer !== undefined) {
        window.clearTimeout(exitTimer)
        markerExitTimers.current.delete(key)
        element.classList.remove('community-map__marker--disappearing')
      }
      let marker = mapLibreMarkers.current.get(key)
      if (!marker || marker.getElement() !== element) {
        marker?.remove()
        if (!reducedMotion) {
          element.classList.add('community-map__marker--appearing')
          const enterTimer = window.setTimeout(() => {
            element.classList.remove('community-map__marker--appearing')
            markerEnterTimers.current.delete(key)
          }, 180)
          markerEnterTimers.current.set(key, enterTimer)
        }
        marker = new Marker({ element, anchor: 'center', opacityWhenCovered: 0.2, subpixelPositioning: true })
          .setLngLat(coordinate).setOffset(offset).addTo(map)
        mapLibreMarkers.current.set(key, marker)
        return
      }
      const lngLat = marker.getLngLat()
      if (lngLat.lng !== coordinate[0] || lngLat.lat !== coordinate[1]) marker.setLngLat(coordinate)
      const currentOffset = marker.getOffset()
      if (Math.abs(currentOffset.x - offset[0]) > 0.1 || Math.abs(currentOffset.y - offset[1]) > 0.1) marker.setOffset(offset)
    })
    mapLibreMarkers.current.forEach((marker, key) => {
      if (liveKeys.has(key) || markerExitTimers.current.has(key)) return
      const element = marker.getElement()
      if (reducedMotion) {
        marker.remove()
        mapLibreMarkers.current.delete(key)
        markerElements.delete(key)
        retainedPlacements.current.delete(key)
        refreshMarkers(current => current + 1)
        return
      }
      element.classList.remove('community-map__marker--appearing')
      element.classList.add('community-map__marker--disappearing')
      const exitTimer = window.setTimeout(() => {
        if (markerExitTimers.current.get(key) !== exitTimer) return
        marker.remove()
        mapLibreMarkers.current.delete(key)
        markerElements.delete(key)
        retainedPlacements.current.delete(key)
        markerExitTimers.current.delete(key)
        refreshMarkers(current => current + 1)
      }, 120)
      markerExitTimers.current.set(key, exitTimer)
    })
  }, [map, markerElements, markerPlacements])

  useEffect(() => {
    const markersOnMap = mapLibreMarkers.current
    const enterTimers = markerEnterTimers.current
    const exitTimers = markerExitTimers.current
    return () => {
      enterTimers.forEach(timer => window.clearTimeout(timer))
      exitTimers.forEach(timer => window.clearTimeout(timer))
      enterTimers.clear()
      exitTimers.clear()
      markersOnMap.forEach(marker => marker.remove())
      markersOnMap.clear()
    }
  }, [map])

  const expandCluster = (group: readonly ProjectedMarker[]) => {
    if (!map) return
    const center: Coordinate = [
      group.reduce((total, item) => total + item.marker.coordinate[0], 0) / group.length,
      group.reduce((total, item) => total + item.marker.coordinate[1], 0) / group.length,
    ]
    const targetZoom = Math.min(CLUSTER_CHOICE_ZOOM, map.getMaxZoom())
    if (map.getZoom() < targetZoom) {
      setClusterChoice(null)
      const { visibleCenter, mapHeight } = visibleMapArea(map)
      map.easeTo({ center, offset: [0, visibleCenter - mapHeight / 2], zoom: targetZoom,
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220 })
      return
    }
    const x = group.reduce((total, item) => total + item.x, 0) / group.length
    const containerRect = map.getContainer().getBoundingClientRect()
    const pageRect = map.getContainer().closest<HTMLElement>('.community-page')?.getBoundingClientRect() ?? containerRect
    const markerX = containerRect.left + x
    const rightSpace = pageRect.right - 12 - markerX
    const leftSpace = markerX - pageRect.left - 12
    setClusterChoice({ key: clusterIdentity(group), markers: group.map(item => item.marker),
      align: rightSpace >= 183 || rightSpace >= leftSpace ? 'right' : 'left' })
  }

  return <div className={['community-map', className].filter(Boolean).join(' ')} data-marker-mode={isMainMap ? markerMode : undefined}
    data-overlay-visible={isMountainSelection ? overlayVisible : undefined}>
    <BaseMap key={mapRetry} className="community-map__base" ariaLabel={ariaLabel} center={center} zoom={zoom}
      routes={routes} enableRouteHover={Boolean(highlightedRoutes?.length)} showNavigationControl={false} onMapReady={onReady}
      alwaysShowCompass={supportsDimensionToggle}
      terrainMode={terrainEnabled ? dimension : undefined} terrainCameraManaged={supportsDimensionToggle}
      onTerrainStatusChange={setTerrainStatus} />
    {mapUnavailable && <div className="community-map__fallback" role="status"><span>지도 배경을 불러오지 못했어요. 목록이나 마커로 후기를 볼 수 있어요.</span>
      <button type="button" onClick={() => { setMapUnavailable(false); setMapRetry(current => current + 1) }}>다시 시도</button></div>}
    {showMapLayers && <div className="community-map__actions af-map-tool-stack">
      <MapLayerAction map={map} />
      {showDimensionToggle && <MapAction className="community-map__dimension" dimensionMode={dimension === '2D' ? '3D' : '2D'}
        aria-label={`${dimension === '2D' ? '3D' : '2D'} 지도 보기`} aria-pressed={dimension === '3D'}
        aria-busy={terrainEnabled && terrainStatus === 'loading'}
        disabled={!map || mapUnavailable || (terrainEnabled && terrainStatus !== 'ready')}
        onDimensionModeChange={() => setDimension(current => current === '2D' ? '3D' : '2D')} />}
      <MapCompassAction alwaysVisible />
      {showCourseSpotsToggle && <MapAction className="community-map__spots-toggle"
        aria-pressed={courseSpotsOnly} aria-label={courseSpotsOnly ? '코스 스팟만 보기 끄기' : '코스 스팟만 보기 켜기'}
        style={{ '--community-course-color': highlightedRouteColor ?? '#19765b' } as CSSProperties}
        icon={<span className="community-map__spots-icon" aria-hidden="true" />}
        onClick={() => onCourseSpotsOnlyChange?.(!courseSpotsOnly)} />}
    </div>}
    {portalPlacements.map(({ key: groupKey, group, element }) => {
      const choiceOpen = visibleClusterChoice?.key === groupKey
      return createPortal(<div onClick={event => event.stopPropagation()}
        className={`community-map__pin ${group.length > 1 ? 'community-map__pin--cluster' : `community-map__pin--${group[0].marker.kind}`}${choiceOpen ? ' community-map__pin--cluster-choice' : ''}${group.length === 1 && group[0].marker.selected ? ' community-map__pin--selected' : ''}`}>
        {group.length > 1 ? <>
          <button type="button" className="community-map__cluster"
            aria-label={`겹친 지도 항목 ${group.length}개 ${markerMode === 'individual' ? '목록 보기' : '확대 또는 목록 보기'}`} onClick={() => expandCluster(group)}><span>{group.length}</span></button>
          {choiceOpen && <div ref={clusterChoicesRef} className={`community-map__cluster-choices community-map__cluster-choices--${visibleClusterChoice.align}`}
            role="dialog" aria-label="겹친 지도 항목 선택"
            onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()} onTouchMove={event => event.stopPropagation()}
            onKeyDown={event => { if (event.key === 'Escape') setClusterChoice(null) }}>
            <button type="button" className="community-map__cluster-close" onClick={() => setClusterChoice(null)} aria-label="목록 닫기">×</button>
            <strong>이 위치의 항목</strong>{visibleClusterChoice.markers.map(marker => <button type="button" className="community-map__cluster-choice" key={markerIdentity(marker)} onClick={() => { onMarkerSelect?.(marker); setClusterChoice(null) }}>{marker.name}</button>)}
          </div>}
        </> : group.map(({ marker }) => <span key={markerIdentity(marker)}>
        {marker.kind === 'current-location'
          ? <CurrentLocationMarker />
          : marker.kind === 'mountain'
          ? renderMountainMarker(marker)
          : marker.kind === 'course-destination'
            ? <span className="community-map__course-destination" style={{ '--community-course-color': marker.color ?? '#19765b' } as CSSProperties}
                role="img" aria-label={`${marker.name} 목적지`}><span aria-hidden="true">⚑</span></span>
          : marker.kind === 'spot' && marker.spotType !== 'other'
            ? <SpotMarker kind={marker.spotType ?? 'photo'} label={marker.name} aria-pressed={marker.selected}
                aria-label={`${marker.targetType === 'FACILITY' ? '공식 시설' : '사용자 스팟'} ${marker.name} 선택`} onClick={() => onMarkerSelect?.(marker)} />
            : <button type="button" className={`community-map__custom-marker community-map__custom-marker--${marker.kind}`}
                style={marker.color ? { '--community-course-color': marker.color } as CSSProperties : undefined}
                aria-label={`${marker.name} 선택`} aria-pressed={marker.selected} onClick={() => onMarkerSelect?.(marker)}>
                <span className="community-map__custom-symbol">{marker.shortLabel ?? <Icon name="Pin" size={18} />}</span>
                {marker.kind !== 'point' && marker.kind !== 'course' && <span className="community-map__custom-label">{marker.label ?? marker.name}</span>}
              </button>}
      </span>)}
      </div>, element, groupKey)
    })}
    {children}
  </div>
}
