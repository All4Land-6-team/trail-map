import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { LineChart } from "echarts/charts";
import { AriaComponent, GridComponent, MarkAreaComponent, MarkLineComponent, VisualMapPiecewiseComponent } from "echarts/components";
import { init, use as registerEChartsModules, type EChartsType } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import type { CourseProfileSample, ProfileVisibility } from "../../types/courseDetail";
import { nearestProfileIndex } from "../../utils/courseProfile";
import { PROFILE_SLOPE_WINDOW_METERS, courseProfileAxes, formatProfileValue, profileSlopeDirection,
  type courseProfilePlot, type ProfileSelection } from "../../utils/courseDetailAnalysis";

registerEChartsModules([LineChart, AriaComponent, GridComponent, MarkAreaComponent, MarkLineComponent, VisualMapPiecewiseComponent, SVGRenderer]);
const GRID = { top: 26, right: 44, bottom: 38, left: 48 };
const ELEVATION_COLOR = "#19765b", UPHILL_COLOR = "#a75212", DOWNHILL_COLOR = "#286b9b", FLAT_COLOR = "#617b6c";
const STEEP_BOUNDARY_COLOR = "#b44232";

type Props = {
  samples: readonly CourseProfileSample[];
  visibility: ProfileVisibility;
  selection: ProfileSelection;
  onSelect: (index: number) => void;
  plot: ReturnType<typeof courseProfilePlot>;
};

export function CourseProfileChart({ samples, visibility, selection, onSelect, plot }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const dragging = useRef<number | null>(null);
  const { sample, index: selectedIndex, slopeSection, activeSteepSection } = selection;
  const slope = slopeSection?.slopePercent ?? null;
  const distance = samples.at(-1)?.distanceKm ?? 0;
  const { slopeSections, highlightedSections } = plot;
  const steepThreshold = slopeSections.length ? plot.steepThreshold : null;
  const elevationData = useMemo(() => samples.map(point => [point.distanceKm, point.elevationMeters]), [samples]);
  const slopeData = useMemo(() => {
    const points: (number | null)[][] = [];
    let previousEnd = -1;
    for (const section of slopeSections) {
      if (previousEnd >= 0 && section.startKm > previousEnd) points.push([section.startKm, null]);
      points.push([section.startKm, section.slopePercent], [section.endKm, section.slopePercent]);
      previousEnd = section.endKm;
    }
    return points;
  }, [slopeSections]);
  const axes = useMemo(() => {
    const slopeValues = slopeData.map(point => point[1]);
    if (steepThreshold !== null) slopeValues.push(-steepThreshold, steepThreshold);
    return courseProfileAxes(samples, slopeValues);
  }, [samples, slopeData, steepThreshold]);

  useEffect(() => {
    if (!host.current) return;
    const chart = init(host.current, undefined, { renderer: "svg" });
    chartRef.current = chart;
    const resizeObserver = new ResizeObserver(() => chart.resize());
    resizeObserver.observe(host.current);
    return () => { resizeObserver.disconnect(); chartRef.current = null; chart.dispose(); };
  }, []);

  useEffect(() => {
    const { distanceMax, elevationMin, elevationMax, slopeMin, slopeMax } = axes;
    const yAxis = (steep: boolean, min: number, max: number) => ({
      type: "value", position: steep ? "left" : "right", show: steep ? visibility.slope : visibility.elevation,
      name: steep ? "경사 (%)" : "고도 (m)", nameGap: 8, min, max, splitNumber: 4,
      nameTextStyle: { color: "#34584a", fontSize: 10, fontFamily: "Noto Sans KR" },
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: steep ? UPHILL_COLOR : ELEVATION_COLOR, fontSize: 10, fontFamily: "Noto Sans KR", hideOverlap: true,
        formatter: (value: number) => `${steep && value > 0 ? "+" : ""}${value.toLocaleString("ko-KR", { maximumFractionDigits: 0 })}${steep ? "%" : ""}` },
      splitLine: { show: !steep || !visibility.elevation, lineStyle: { color: "#e4ebe4" } },
    });
    const markArea = { silent: true, data: highlightedSections.map(section => [
      { xAxis: section.startKm, itemStyle: { color: section === activeSteepSection ? "rgba(211, 112, 40, 0.29)" : "rgba(222, 141, 68, 0.16)" } },
      { xAxis: section.endKm },
    ]) };
    const steepBoundary = (percent: number) => ({
      yAxis: percent,
      lineStyle: { color: STEEP_BOUNDARY_COLOR, width: 1.4 },
      label: { show: true, formatter: `급경사 ${percent > 0 ? "+" : "−"}${Math.abs(percent).toLocaleString("ko-KR")}%`,
        position: percent > 0 ? "insideEndBottom" : "insideEndTop", distance: 3,
        color: STEEP_BOUNDARY_COLOR, fontSize: 10, fontFamily: "Noto Sans KR",
        backgroundColor: "rgba(255, 255, 255, 0.92)", padding: [1, 3], borderRadius: 2 },
    });
    const marker = (id: string, axis: number, value: number | null, color: string) => ({ id, type: "line", yAxisIndex: axis,
      data: [[sample.distanceKm, value]], symbol: "circle", symbolSize: 8, silent: true, z: 5,
      itemStyle: { color: "#fff", borderColor: color, borderWidth: 2 } });
    const cursorBounds = visibility.elevation ? [elevationMin, elevationMax] : [slopeMin, slopeMax];
    chartRef.current?.setOption({
      animation: false,
      aria: { enabled: true, description: `같은 거리에서 고도(m)와 ${PROFILE_SLOPE_WINDOW_METERS}m 평균 경사(%)를 읽는 그래프입니다. 빈 구간은 결측입니다. 주황색 음영은 강조된 급경사 구간입니다. ${visibility.slope && steepThreshold !== null ? `붉은 가로선은 경사 절댓값 ${steepThreshold}%의 급경사 기준입니다. ` : ""}좌우 방향키로 위치를 선택할 수 있습니다.` },
      grid: GRID,
      xAxis: { type: "value", min: 0, max: distanceMax, splitNumber: 3, name: "거리 (km)", nameLocation: "middle", nameGap: 25,
        nameTextStyle: { color: "#526b60", fontSize: 11, fontFamily: "Noto Sans KR" },
        axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false },
        axisLabel: { color: "#526b60", fontSize: 10, fontFamily: "Noto Sans KR", hideOverlap: true, showMaxLabel: true,
          formatter: (value: number) => Number(value.toFixed(2)).toString() } },
      yAxis: [yAxis(true, slopeMin, slopeMax), yAxis(false, elevationMin, elevationMax)],
      visualMap: visibility.slope ? [{ type: "piecewise", show: false, dimension: 1, seriesIndex: visibility.elevation ? 1 : 0,
        pieces: [...(slopeMin < 0 ? [{ gte: slopeMin, lt: 0, color: DOWNHILL_COLOR }] : []),
          { value: 0, color: FLAT_COLOR }, ...(slopeMax > 0 ? [{ gt: 0, lte: slopeMax, color: UPHILL_COLOR }] : [])] }] : [],
      series: [
        ...(visibility.elevation ? [{ id: "elevation", name: "고도", type: "line", yAxisIndex: 1,
          data: elevationData, connectNulls: false, symbol: "none", z: 2,
          lineStyle: { color: ELEVATION_COLOR, width: 2 }, areaStyle: { color: ELEVATION_COLOR, opacity: .11 },
          emphasis: { disabled: true }, markArea }] : []),
        ...(visibility.slope ? [{ id: "slope", name: "평균 경사", type: "line", yAxisIndex: 0,
          data: slopeData, connectNulls: false, symbol: "none", z: 3, lineStyle: { width: 2 },
          emphasis: { disabled: true }, ...(!visibility.elevation ? { markArea } : {}),
          markLine: { silent: true, symbol: "none", lineStyle: { color: "#9baea4", type: "solid", width: 1 },
            label: { show: false }, data: [{ yAxis: 0 },
              ...(steepThreshold === null ? [] : [steepBoundary(steepThreshold), steepBoundary(-steepThreshold)]),
            ] } }] : []),
        { id: "selection-cursor", name: "선택 위치", type: "line", yAxisIndex: visibility.elevation ? 1 : 0,
          data: cursorBounds.map(value => [sample.distanceKm, value]), symbol: "none", silent: true, z: 4,
          lineStyle: { color: activeSteepSection ? "#c44f2c" : "#7b9b8a",
            type: activeSteepSection ? "solid" : "dashed", width: activeSteepSection ? 2 : 1 } },
        ...(visibility.elevation ? [marker("elevation-selection", 1, sample.elevationMeters, ELEVATION_COLOR)] : []),
        ...(visibility.slope ? [marker("slope-selection", 0, slope, slope === null || slope === 0 ? FLAT_COLOR : slope < 0 ? DOWNHILL_COLOR : UPHILL_COLOR)] : []),
      ],
    }, { notMerge: true });
  }, [activeSteepSection, axes, elevationData, highlightedSections, sample, slope, slopeData, steepThreshold, visibility]);

  function choosePointer(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left - GRID.left) / Math.max(1, bounds.width - GRID.left - GRID.right)));
    const index = nearestProfileIndex(samples, ratio * axes.distanceMax);
    if (index >= 0) onSelect(index);
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    let next = selectedIndex;
    if (event.key === "ArrowRight") next += Number(samples[next].distanceKm <= sample.distanceKm);
    else if (event.key === "ArrowLeft") next -= Number(samples[next].distanceKm >= sample.distanceKm);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = samples.length - 1;
    else return;
    event.preventDefault();
    onSelect(Math.max(0, Math.min(samples.length - 1, next)));
  }

  return <div className="course-profile-chart" role="slider" tabIndex={0} aria-label="코스 프로필 위치"
    aria-valuemin={0} aria-valuemax={distance} aria-valuenow={sample.distanceKm}
    aria-valuetext={formatProfileValue(sample.distanceKm, "km", 2)
      + (visibility.elevation ? ", 고도 " + formatProfileValue(sample.elevationMeters, "m") : "")
      + (visibility.slope ? ", 평균 경사 " + formatProfileValue(slope, "%") + ", " + profileSlopeDirection(slope) : "")
      + (activeSteepSection ? ", 급경사 강조 구간" : "")}
    data-profile-index={selectedIndex} data-elevation={visibility.elevation} data-slope={visibility.slope}
    onKeyDown={keyDown} onPointerDown={event => {
      if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
      dragging.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.focus({ preventScroll: true });
      choosePointer(event);
    }} onPointerMove={event => { if (dragging.current === event.pointerId) choosePointer(event); }}
    onPointerUp={event => {
      if (dragging.current !== event.pointerId) return;
      choosePointer(event);
      dragging.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }} onPointerCancel={() => { dragging.current = null; }} onLostPointerCapture={() => { dragging.current = null; }}>
    <div ref={host} className="course-profile-chart__render" />
  </div>;
}
