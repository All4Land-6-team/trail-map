import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LngLatBounds, Marker, type FilterSpecification, type GeoJSONSource, type GeoJSONSourceSpecification, type MapLayerMouseEvent, type MapLibreMap } from "maplibre-gl";
import BaseMap from "./BaseMap";
import { CurrentLocationMarker } from "./CurrentLocationMarker";
import { MapAction, type MapDimension } from "./MapAction";
import { MapRecenterCompassAction } from "./MapRecenterCompassAction";
import { MapLayerAction } from "./MapLayerAction";
import { supportsTerrain, type TerrainStatus } from "./terrain";
import type { Course } from "../../types/course";
import type { CourseProfileSample, CourseSpot } from "../../types/courseDetail";
import { SpotMarker } from "./SpotMarker";
import { useEnhancedCourseRoute, reducedRouteMotion } from "./useEnhancedCourseRoute";
import { useCourseRoutePreview } from "./useCourseRoutePreview";
import { recoverRouteTerrain, spotFocusZoom } from "./routeMapCamera";
import { isFoodSpot } from "../../utils/courseProfile.ts";
import type { SlopeColorPath, SteepProfilePath } from "../../utils/courseDetailAnalysis";
import { checkLocation } from "../../hooks/useLocationPermission";
import { fetchOsmFoodPois, foodPoiLayerIds, foodPoiSources, nearestOsmFoodPois, toOsmFoodPoi, type OsmFoodPoi } from "./osmFoodPoi";
import "./course-route-map.css";

const summitAsset = new URL("../../assets/icons/course-summit.svg", import.meta.url).href;
const detailPeakAsset = new URL("../../assets/icons/detail-peak.svg", import.meta.url).href;
const detailSummitAsset = new URL("../../assets/icons/detail-summit.svg", import.meta.url).href;
const profilePositionAsset = new URL("../../assets/icons/profile-position.svg", import.meta.url).href;
const courseOverviewAsset = new URL("../../assets/icons/course-overview.svg", import.meta.url).href;
const SOURCE = "discovery-course-routes";
const ROUTE_LAYER = "discovery-course-lines";
const ACTIVE_OUTLINE = "discovery-active-outline";
const ACTIVE_ROUTE = "discovery-active-route";
const STEEP_SOURCE = "detail-steep-profile";
const STEEP_LAYER = "detail-steep-profile-line";
const SLOPE_SOURCE = "detail-slope-color";
const SLOPE_LAYER = "detail-slope-color-line";
const DETAIL_ROUTE_WIDTH = 4;
export type CourseRouteMapProps = {
  courses: readonly Course[];
  enhanced?: boolean;
  onPreviewStart?: () => void;
  onPreviewEnd?: () => void;
  selected: Course | null;
  mountainId?: string;
  center: [number, number];
  mapBottomInset?: number;
  onSelect: (id: string) => void;
  onNotify: (message: string) => void;
  variant?: "list" | "detail";
  profileSample?: CourseProfileSample | null;
  /** 상세 지도에서 코스선을 프로필 그래프와 같은 경사 색으로 칠한다. */
  slopePaths?: readonly SlopeColorPath[];
  steepSections?: readonly SteepProfilePath[];
  activeSteepId?: number;
  onSteepSectionSelect?: (id: number) => void;
  summitCoordinate?: [number, number] | null;
  summitLabel?: string;
  dataLabel?: string | null;
  spots?: readonly CourseSpot[];
  spotVisibility?: boolean;
  selectedSpotId?: string;
  focusSpotId?: string;
  showSpotLabels?: boolean;
  extraMapAction?: ReactNode;
  onSpotSelect?: (id: string) => void;
  osmFoodEnabled?: boolean;
  onOsmFoodSelect?: (poi: OsmFoodPoi) => void;
  selectedOsmFood?: Pick<OsmFoodPoi, "id" | "name" | "coordinate"> | null;
};

export function CourseRouteMap({ courses, selected, enhanced = false, onPreviewStart, onPreviewEnd, mountainId, center, mapBottomInset = 0, onSelect, onNotify, variant = "list", profileSample,
  slopePaths, steepSections, activeSteepId, onSteepSectionSelect,
  summitCoordinate, summitLabel = "정상", dataLabel, spots, spotVisibility, selectedSpotId, focusSpotId, showSpotLabels = false, extraMapAction, onSpotSelect,
  osmFoodEnabled = false, onOsmFoodSelect, selectedOsmFood }: CourseRouteMapProps) {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [currentLocation, setCurrentLocation] = useState<[number, number] | null>(null);
  const [currentLocationElement] = useState(() => document.createElement("div"));
  const [readyInput, setReadyInput] = useState<{ map: MapLibreMap; courses: readonly Course[] } | null>(null);
  const routesReady = readyInput?.map === map && readyInput?.courses === courses;
  const [dimension, setDimension] = useState<MapDimension>("2D");
  const [terrainStatus, setTerrainStatus] = useState<TerrainStatus>("idle");
  const [summit, setSummit] = useState<{ x: number; y: number } | null>(null);
  const [profilePoint, setProfilePoint] = useState<{ x: number; y: number } | null>(null);
  const [spotPoints, setSpotPoints] = useState<readonly { spot: CourseSpot; x: number; y: number }[]>([]);
  const [osmFoodPois, setOsmFoodPois] = useState<readonly OsmFoodPoi[]>([]);
  const [osmFoodMarkerPoints, setOsmFoodMarkerPoints] = useState<readonly { poi: OsmFoodPoi; x: number; y: number }[]>([]);
  const fittedCourse = useRef<{ map: MapLibreMap; courseId: string } | null>(null);
  const terrainEnabled = supportsTerrain(mountainId ?? selected?.mountainId ?? courses[0]?.mountainId);
  const onReady = useCallback((instance: MapLibreMap | null) => setMap(instance), []);
  useEffect(() => {
    if (!map || !currentLocation || variant !== "list") return;
    const marker = new Marker({ element: currentLocationElement, anchor: "center" })
      .setLngLat(currentLocation).addTo(map);
    return () => { marker.remove(); };
  }, [map, currentLocation, currentLocationElement, variant]);
  const enhancedRoute = useEnhancedCourseRoute(map, enhanced, selected, dimension, mapBottomInset);
  const preview = useCourseRoutePreview({ map, enabled: enhanced && dimension === "3D" && terrainStatus === "ready",
    courseId: selected?.id, metrics: enhancedRoute.metrics, activeSlot: enhancedRoute.activeSlot,
    onStart: onPreviewStart, onEnd: onPreviewEnd, fitWhole: enhancedRoute.fitWhole, interruptCamera: enhancedRoute.interruptCamera });
  const finishPreview = preview.finish;
  useEffect(() => {
    if (enhanced && terrainStatus === "error") {
      recoverRouteTerrain(map, () => finishPreview(false), setDimension, reducedRouteMotion());
    }
  }, [map, enhanced, terrainStatus, finishPreview]);

  useEffect(() => {
    if (!map) return;
    let pending = true;
    function updateRoutes() {
      // 분석 응답 시점에 이전 GeoJSON source가 처리 중이면 load 이벤트는 이미 끝났을 수 있다.
      // idle에서 한 번 더 반영하되, 반영 후 idle마다 setData·카메라 맞춤을 반복하지 않는다.
      if (!map || !map.isStyleLoaded()) { pending = true; return; }
      pending = false;
      const data: GeoJSONSourceSpecification["data"] = { type: "FeatureCollection", features: courses.map(course => ({
        type: "Feature", properties: { courseId: course.id }, geometry: { type: "LineString", coordinates: course.routeCoordinates },
      })) };
      if (!map.getSource(SOURCE)) {
        map.addSource(SOURCE, { type: "geojson", data });
        map.addLayer({ id: ROUTE_LAYER, type: "line", source: SOURCE,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#94b6a0", "line-width": 3, "line-opacity": 0.7 } });
        map.addLayer({ id: ACTIVE_OUTLINE, type: "line", source: SOURCE,
          layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 9 } });
        map.addLayer({ id: ACTIVE_ROUTE, type: "line", source: SOURCE,
          layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#19765b", "line-width": 6 } });
      } else { (map.getSource(SOURCE) as GeoJSONSource).setData(data); }
      const filter: FilterSpecification = ["==", ["get", "courseId"], selected?.id ?? ""];
      map.setFilter(ACTIVE_OUTLINE, filter);
      map.setFilter(ACTIVE_ROUTE, filter);
      map.setLayoutProperty(ACTIVE_ROUTE, "visibility", enhanced ? "none" : "visible");
      map.setLayoutProperty(ACTIVE_OUTLINE, "visibility", enhanced ? "none" : "visible");
      map.setPaintProperty(ROUTE_LAYER, "line-opacity", enhanced ? .32 : .7);
      map.setPaintProperty(ROUTE_LAYER, "line-width", enhanced ? 2 : 3);
      if (enhanced) return;
      const height = map.getContainer().clientHeight;
      const inset = Math.min(mapBottomInset, Math.max(0, height - 1));
      const visibleHeight = Math.max(1, height - inset);
      const padding = { top: Math.min(110, visibleHeight * 0.35), bottom: inset + Math.min(36, visibleHeight * 0.15), left: 35, right: 82 };
      const focusedSpot = spots?.find(spot => spot.id === focusSpotId);
      const routeBounds = selected?.routeCoordinates.length ? new LngLatBounds() : null;
      if (routeBounds) {
        selected!.routeCoordinates.forEach(point => routeBounds.extend(point));
        spots?.forEach(spot => routeBounds.extend(spot.coordinate));
      }
      if (focusedSpot) {
        // 스팟이 선택된 채로 진입하면 경로 맞춤을 거치지 않으므로, 경로 전체가 보이는 배율을 먼저 맞춘다.
        const fitZoom = routeBounds && (fittedCourse.current?.map !== map || fittedCourse.current.courseId !== selected!.id)
          ? map.cameraForBounds(routeBounds, { padding, maxZoom: 15 })?.zoom : undefined;
        if (fitZoom !== undefined) fittedCourse.current = { map, courseId: selected!.id };
        const baseZoom = fitZoom ?? map.getZoom();
        map.easeTo({ center: focusedSpot.coordinate,
          zoom: isFoodSpot(focusedSpot) ? spotFocusZoom(baseZoom) : baseZoom, padding,
          offset: [0, 20], duration: fitZoom !== undefined ? 0 : 200 });
      } else if (routeBounds) {
        fittedCourse.current = { map, courseId: selected!.id };
        map.fitBounds(routeBounds, { padding, maxZoom: 15, bearing: map.getBearing(), duration: 0 });
      } else { map.jumpTo({ center, zoom: 12 }); }
    }
    map.on("load", updateRoutes);
    map.on("resize", updateRoutes);
    const onIdle = () => {
      if (pending) updateRoutes();
      if (!pending && map.getSource(SOURCE) && map.isSourceLoaded(SOURCE)) setReadyInput(current =>
        current?.map === map && current.courses === courses ? current : { map, courses });
    };
    map.on("idle", onIdle);
    updateRoutes();
    return () => { map.off("load", updateRoutes); map.off("resize", updateRoutes); map.off("idle", onIdle); };
  }, [map, courses, selected, center, focusSpotId, spots, mapBottomInset, enhanced]);

  useEffect(() => {
    if (!map) return;
    const selectRoute = (event: MapLayerMouseEvent) => {
      const id = event.features?.[0]?.properties?.courseId;
      if (typeof id === "string") onSelect(id);
    };
    map.on("click", ROUTE_LAYER, selectRoute);
    return () => { map.off("click", ROUTE_LAYER, selectRoute); };
  }, [map, onSelect]);

  useEffect(() => {
    if (!map || variant !== "detail") return;
    const data: GeoJSONSourceSpecification["data"] = { type: "FeatureCollection", features: (slopePaths ?? []).map(path => ({
      type: "Feature", properties: { color: path.color, level: path.level },
      geometry: { type: "LineString", coordinates: path.coordinates },
    })) };
    let applied: GeoJSONSource | undefined;
    const update = () => {
      if (!map.getLayer(ACTIVE_ROUTE)) return;
      // 상세 지도는 목록보다 얇은 코스선을 쓴다. 공용 레이어라 상세에서만 굵기를 바꾼다.
      map.setPaintProperty(ACTIVE_ROUTE, "line-width", DETAIL_ROUTE_WIDTH);
      map.setPaintProperty(ACTIVE_OUTLINE, "line-width", DETAIL_ROUTE_WIDTH + 3);
      let source = map.getSource<GeoJSONSource>(SLOPE_SOURCE);
      if (!source) {
        if (!data.features.length || !map.isStyleLoaded()) return;
        map.addSource(SLOPE_SOURCE, { type: "geojson", data });
        source = map.getSource<GeoJSONSource>(SLOPE_SOURCE);
      } else if (source !== applied) source.setData(data);
      applied = source;
      // 경사 색은 초록 코스선 위, 급경사 선택 표시 아래에 둔다.
      if (!map.getLayer(SLOPE_LAYER)) map.addLayer({
        id: SLOPE_LAYER, type: "line", source: SLOPE_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": ["get", "color"], "line-width": DETAIL_ROUTE_WIDTH },
      }, map.getLayer(STEEP_LAYER) ? STEEP_LAYER : undefined);
      map.setLayoutProperty(SLOPE_LAYER, "visibility", enhanced ? "none" : "visible");
    };
    map.on("idle", update);
    update();
    return () => { map.off("idle", update); };
  }, [map, variant, slopePaths, enhanced]);

  useEffect(() => {
    if (!map || variant !== "detail") return;
    const data: GeoJSONSourceSpecification["data"] = { type: "FeatureCollection", features: (steepSections ?? []).map(path => ({
      type: "Feature", properties: { sectionId: path.id, courseId: selected?.id ?? "", active: path.id === activeSteepId },
      geometry: { type: "LineString", coordinates: path.coordinates },
    })) };
    let applied: GeoJSONSource | undefined;
    const update = () => {
      if (!map.getLayer(ACTIVE_ROUTE)) return;
      let source = map.getSource<GeoJSONSource>(STEEP_SOURCE);
      if (!source) {
        if (!data.features.length || !map.isStyleLoaded()) return;
        map.addSource(STEEP_SOURCE, { type: "geojson", data });
        source = map.getSource<GeoJSONSource>(STEEP_SOURCE);
      } else if (source !== applied) source.setData(data);
      applied = source;
      if (!map.getLayer(STEEP_LAYER)) map.addLayer({
        id: STEEP_LAYER, type: "line", source: STEEP_SOURCE,
        layout: { "line-cap": "round", "line-join": "round" },
        // 급경사 구간은 경사 색 선이 이미 보여 주므로 누를 자리만 두고, 선택된 구간만 진한 선으로 강조한다.
        paint: { "line-color": "#b23d22", "line-width": ["case", ["==", ["get", "active"], true], DETAIL_ROUTE_WIDTH + 2, 12],
          "line-opacity": ["case", ["==", ["get", "active"], true], 1, 0] },
      });
    };
    map.on("idle", update);
    update();
    return () => { map.off("idle", update); };
  }, [map, variant, steepSections, activeSteepId, selected?.id]);

  useEffect(() => {
    if (!map || !steepSections?.length || !onSteepSectionSelect) return;
    const layers = [STEEP_LAYER];
    const selectSteep = (event: MapLayerMouseEvent) => {
      if (!map.getLayer(STEEP_LAYER)) return;
      const { point: { x, y } } = event;
      const feature = map.queryRenderedFeatures(event.point, { layers })[0]
        ?? map.queryRenderedFeatures([[x - 7, y - 7], [x + 7, y + 7]], { layers })[0];
      const id = feature?.properties.sectionId;
      if (feature?.properties.courseId === selected?.id && typeof id === "number"
        && steepSections.some(path => path.id === id)) onSteepSectionSelect(id);
    };
    map.on("click", selectSteep);
    return () => { map.off("click", selectSteep); };
  }, [map, steepSections, onSteepSectionSelect, selected?.id]);

  useEffect(() => {
    if (!map || !osmFoodEnabled || !onOsmFoodSelect) return;
    const canvas = map.getCanvas();
    const foodAt = (event: MapLayerMouseEvent) => {
      const layers = foodPoiLayerIds(map.getStyle().layers);
      if (!layers.length) return null;
      return map.queryRenderedFeatures(event.point, { layers })
        .map(feature => toOsmFoodPoi(feature, [event.lngLat.lng, event.lngLat.lat]))
        .find((poi): poi is OsmFoodPoi => poi !== null) ?? null;
    };
    const selectFood = (event: MapLayerMouseEvent) => {
      const poi = foodAt(event);
      if (!poi) return;
      event.preventDefault();
      onOsmFoodSelect(poi);
    };
    const updateCursor = (event: MapLayerMouseEvent) => {
      const food = foodAt(event);
      if (food) {
        canvas.dataset.osmFoodCursor = "true";
        canvas.style.cursor = "pointer";
      } else if (canvas.dataset.osmFoodCursor) {
        delete canvas.dataset.osmFoodCursor;
        canvas.style.cursor = "";
      }
    };
    map.on("click", selectFood);
    map.on("mousemove", updateCursor);
    return () => {
      map.off("click", selectFood);
      map.off("mousemove", updateCursor);
      if (canvas.dataset.osmFoodCursor) {
        delete canvas.dataset.osmFoodCursor;
        canvas.style.cursor = "";
      }
    };
  }, [map, osmFoodEnabled, onOsmFoodSelect]);

  useEffect(() => {
    if (!map || !osmFoodEnabled) return;
    const controller = new AbortController();
    let remoteLoaded = false;
    const updateFoodPois = () => {
      if (remoteLoaded || !map.isStyleLoaded()) return;
      const features = foodPoiSources(map.getStyle().layers).flatMap(({ source, sourceLayer }) => {
        try { return map.querySourceFeatures(source, { sourceLayer }); }
        catch { return []; }
      });
      const origin = selected?.routeCoordinates[0] ?? center;
      const next = nearestOsmFoodPois(features, origin, 8);
      setOsmFoodPois(current => current.length === next.length
        && current.every((poi, index) => poi.id === next[index]?.id) ? current : next);
    };
    map.on("idle", updateFoodPois);
    updateFoodPois();
    const origin = selected?.routeCoordinates[0] ?? center;
    void fetchOsmFoodPois(origin, controller.signal).then(pois => {
      remoteLoaded = true;
      if (pois.length) setOsmFoodPois(pois);
    }).catch(() => { /* 외부 OSM 조회 실패 시 로드된 타일 POI를 유지한다. */ });
    return () => {
      controller.abort();
      map.off("idle", updateFoodPois);
    };
  }, [map, osmFoodEnabled, selected, center]);

  useEffect(() => {
    if (!map) return;
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  useEffect(() => {
    if (!map) return;
    if (enhanced && !profileSample && !spots?.length && !osmFoodPois.length) return;
    const update = () => {
      const point = summitCoordinate ?? selected?.routeCoordinates.at(-1);
      if (!enhanced) setSummit(point ? map.project(point) : null);
      setProfilePoint(profileSample ? map.project(profileSample.coordinate) : null);
      if (spots?.length) setSpotPoints(spots.map(spot => ({ spot, ...map.project(spot.coordinate) })));
      else setSpotPoints(current => current.length ? [] : current);
      setOsmFoodMarkerPoints(osmFoodEnabled
        ? osmFoodPois.map(poi => ({ poi, ...map.project(poi.coordinate) })) : []);
    };
    map.on("move", update);
    map.on("resize", update);
    update();
    return () => { map.off("move", update); map.off("resize", update); };
  }, [map, selected, summitCoordinate, profileSample, spots, osmFoodEnabled, osmFoodPois, enhanced]);

  useEffect(() => {
    if (!terrainEnabled && !enhanced) map?.easeTo({ pitch: dimension === "3D" ? 50 : 0, duration: 350 });
  }, [map, dimension, terrainEnabled, enhanced]);

  async function recenter() {
    preview.pause();
    if (!map) return false;
    if (variant === "list") {
      const result = await checkLocation();
      if (result.status !== "granted") {
        onNotify(result.status === "denied" || result.status === "blocked"
          ? "위치 권한을 허용하면 현재 위치로 이동할 수 있어요."
          : "현재 위치를 확인하지 못했어요. 다시 시도해 주세요.");
        return false;
      }
      const coordinate: [number, number] = [result.position.coords.longitude, result.position.coords.latitude];
      setCurrentLocation(coordinate);
      map.flyTo({ center: coordinate, zoom: 14, duration: 500 });
      return true;
    }
    if (enhanced && enhancedRoute.metrics.valid) { enhancedRoute.fitWhole(); return; }
    if (selected?.routeCoordinates.length) {
      const bounds = new LngLatBounds();
      selected.routeCoordinates.forEach(point => bounds.extend(point));
      spots?.forEach(spot => bounds.extend(spot.coordinate));
      const inset = Math.min(mapBottomInset, Math.max(0, map.getContainer().clientHeight - 1));
      const visibleHeight = Math.max(1, map.getContainer().clientHeight - inset);
      map.fitBounds(bounds, { padding: { top: Math.min(110, visibleHeight * .35), bottom: inset + Math.min(36, visibleHeight * .15), left: 35, right: 82 }, maxZoom: 15, bearing: map.getBearing(), duration: 500 });
    } else map.easeTo({ center, zoom: 12, duration: 500 });
  }

  const visibleSpotPoints = spotPoints.filter(({ spot }) => spot.courseId === selected?.id);
  const renderSpot = ({ spot, x, y }: { spot: CourseSpot; x: number; y: number }) => {
    if (spot.kind === "restaurant" || spot.kind === "cafe") return null;
    return <SpotMarker key={spot.id} kind={spot.kind} source={spot.communityTarget?.targetType === "USER_SPOT" ? "user" : "official"} compact
      className="course-map__spot"
      style={{ left: x, top: y }} data-spot-id={spot.id}
      aria-label={`${spot.name} ${spot.communityTarget && spot.id === selectedSpotId ? '커뮤니티 상세 보기' : '지도에서 선택'}`}
      aria-pressed={spot.id === selectedSpotId}
      label={showSpotLabels ? spot.name : undefined}
      onClick={event => { event.stopPropagation(); onSpotSelect?.(spot.id); }} />;
  };

  return <div className={`course-map course-map--${variant}`} data-selected-course={selected?.id ?? ""} data-map-mode={dimension} data-route-ready={routesReady}
    data-steep-section-count={steepSections?.length} data-active-steep-section={activeSteepId}
    data-spots-visible={spotVisibility === undefined ? undefined : spotVisibility}
    style={{ "--course-map-bottom-inset": `${mapBottomInset}px` } as CSSProperties}
    data-route-count={courses.length} data-route-coordinate-count={courses.reduce((total, course) => total + course.routeCoordinates.length, 0)}
    aria-label={selected ? `지도 경로: ${selected.name}` : "코스 지도"}>
    {currentLocation && variant === "list" && createPortal(<CurrentLocationMarker />, currentLocationElement)}
    <BaseMap className="course-map__base" showNavigationControl={false} onMapReady={onReady}
      terrainBeforeLayerId={ROUTE_LAYER} terrainMode={terrainEnabled ? dimension : undefined}
      terrainCameraManaged={enhanced}
      onTerrainStatusChange={setTerrainStatus} />
    {!enhanced && summit && (variant === "list" || summitCoordinate) && <div className="course-map__summit" style={{ left: summit.x, top: summit.y }}>
      {variant === "detail" ? <><img className="course-map__peak" src={detailPeakAsset} alt="" />
        <img src={detailSummitAsset} alt="" /><span>{summitLabel}</span></> : <><img src={summitAsset} alt="" /><span>{summitLabel}</span></>}
    </div>}
    {profilePoint && profileSample && <span className="course-map__profile-point"
      data-profile-distance={profileSample.distanceKm} data-profile-coordinate={profileSample.coordinate.join(",")}
      style={{ left: profilePoint.x, top: profilePoint.y }} aria-label={`그래프 선택 위치 ${profileSample.distanceKm.toFixed(1)} km`}>
      <img src={profilePositionAsset} alt="" />
    </span>}
    {spots?.length ? visibleSpotPoints.map(point => renderSpot(point)) : null}
    {osmFoodEnabled && osmFoodMarkerPoints.map(({ poi, x, y }) => {
      const selectedFood = poi.id === selectedOsmFood?.id;
      return <SpotMarker key={poi.id} kind={poi.kind} compact
        className={["course-map__spot", "course-map__osm-food-marker", selectedFood && "course-map__osm-food-marker--selected"]
          .filter(Boolean).join(" ")}
        style={{ left: x, top: y }} data-osm-food-id={poi.id}
        aria-label={`${poi.name} ${selectedFood ? "선택됨" : "지도에서 선택"}`} aria-pressed={selectedFood}
        label={selectedFood ? poi.name : undefined}
        onClick={event => { event.stopPropagation(); onOsmFoodSelect?.(poi); }} />;
    })}
    <div className="course-map__actions af-map-tool-stack">
      <MapLayerAction map={map} />
      <MapAction dimensionMode={dimension === "2D" ? "3D" : "2D"} aria-label={`${dimension === "2D" ? "3D" : "2D"} 지도 보기`}
        aria-busy={terrainEnabled && terrainStatus === "loading"}
        disabled={!map || (terrainEnabled && terrainStatus !== "ready")}
        onDimensionModeChange={() => setDimension(current => current === "2D" ? "3D" : "2D")} />
      {enhanced && <MapAction className="course-map__overview" aria-label="전체 코스" icon={<img src={courseOverviewAsset} alt="" />}
        disabled={!map || !enhancedRoute.metrics.valid}
        onClick={() => { preview.finish(false); enhancedRoute.fitWhole(); }} />}
      {extraMapAction}
    </div>
    <div className="course-map__location af-map-tool-stack">
      <MapRecenterCompassAction key={selected?.id ?? "no-course"} map={map} onRecenter={recenter}
        recenterLabel={variant === "list" ? "현재 위치로 이동" : undefined} />
    </div>
    {enhanced && dimension === "3D" && <div className="course-map__preview" data-preview-state={preview.state}>
      {preview.state === "idle" ? <button type="button" disabled={!preview.available} onClick={preview.play}>코스 미리보기</button>
        : <><button type="button" onClick={() => preview.state === "playing" ? preview.pause() : preview.play()}>{preview.state === "playing" ? "일시정지" : "재생"}</button>
          <button type="button" onClick={() => preview.finish()}>종료</button><span className="course-map__preview-note">12초 코스 둘러보기 · 실제 이동 아님</span></>}
      {!enhancedRoute.metrics.valid && <span className="course-map__preview-note">연결된 경로를 확인할 수 없어 재생할 수 없어요.</span>}
    </div>}
    {dataLabel !== null && <span className="course-map__example">{dataLabel ?? (variant === "detail" ? "경로·분석 예시" : "예시 경로")}</span>}
  </div>;
}
