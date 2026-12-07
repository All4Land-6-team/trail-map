import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { LineChart } from "echarts/charts";
import { AriaComponent, GridComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, VisualMapPiecewiseComponent } from "echarts/components";
import { init, use as registerEChartsModules, type EChartsType } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import type { CourseProfileSample } from "../../types/courseDetail";
import { nearestProfileIndex } from "../../utils/courseProfile";
import { PROFILE_SLOPE_COLORS, PROFILE_SLOPE_LEVELS, PROFILE_SLOPE_LEVEL_LABELS, PROFILE_SLOPE_WINDOW_METERS, courseProfileAxes, formatProfileValue, profileSlopeDirection,
  profileSlopeLevel, type courseProfilePlot, type ProfileSelection } from "../../utils/courseDetailAnalysis";

registerEChartsModules([LineChart, AriaComponent, GridComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent,
  VisualMapPiecewiseComponent, SVGRenderer]);
const GRID = { top: 28, right: 14, bottom: 26, left: 40 };
const FONT = "Noto Sans KR";
const NO_SLOPE_COLOR = "#a9bab1", INK = "#173d32";

type Props = {
  samples: readonly CourseProfileSample[];
  selection: ProfileSelection;
  onSelect: (index: number) => void;
  plot: ReturnType<typeof courseProfilePlot>;
};

export function CourseProfileChart({ samples, selection, onSelect, plot }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const dragging = useRef<number | null>(null);
  const { sample, index: selectedIndex, slopeSection, activeSteepSection } = selection;
  const slope = slopeSection?.slopePercent ?? null;
  const distance = samples.at(-1)?.distanceKm ?? 0;
  const { colorRuns } = plot;
  const elevationData = useMemo(() => samples.map(point => [point.distanceKm, point.elevationMeters]), [samples]);
  const axes = useMemo(() => courseProfileAxes(samples), [samples]);
  const peak = useMemo(() => samples.reduce<CourseProfileSample | null>((best, point) =>
    point.elevationMeters !== null && Number.isFinite(point.elevationMeters)
      && (best === null || point.elevationMeters > (best.elevationMeters ?? -Infinity)) ? point : best, null), [samples]);
  const usedLevels = useMemo(() => PROFILE_SLOPE_LEVELS.filter(level => colorRuns.some(run => run.level === level)), [colorRuns]);

  useEffect(() => {
    if (!host.current) return;
    const chart = init(host.current, undefined, { renderer: "svg" });
    chartRef.current = chart;
    const resizeObserver = new ResizeObserver(() => chart.resize());
    resizeObserver.observe(host.current);
    return () => { resizeObserver.disconnect(); chartRef.current = null; chart.dispose(); };
  }, []);

  useEffect(() => {
    const { distanceMax, elevationMin, elevationMax } = axes;
    const label = (color: string) => ({ color, fontSize: 10, fontFamily: FONT });
    const pointColor = slope === null ? NO_SLOPE_COLOR : PROFILE_SLOPE_COLORS[profileSlopeLevel(slope)];
    chartRef.current?.setOption({
      animation: false,
      aria: { enabled: true, description: `거리에 따른 고도(m) 그래프입니다. 선과 면의 색은 ${PROFILE_SLOPE_WINDOW_METERS}m 평균 경사 단계로, 초록은 완만(10% 미만, 내리막 포함), 노랑은 보통(10~20%), 주황은 가파름(20~30%), 빨강은 급경사(30% 이상)입니다. 빈 구간은 결측입니다. 좌우 방향키로 위치를 선택할 수 있습니다.` },
      grid: GRID,
      xAxis: { type: "value", min: 0, max: distanceMax, splitNumber: 3,
        axisLine: { lineStyle: { color: "#e3eae3" } }, axisTick: { show: false }, splitLine: { show: false },
        axisLabel: { ...label("#8b9c91"), hideOverlap: true, showMaxLabel: false,
          formatter: (value: number) => value ? `${Number(value.toFixed(2))} km` : "0" } },
      yAxis: { type: "value", ...elevationScale(elevationMin, elevationMax),
        axisLine: { show: false }, axisTick: { show: false }, splitLine: { lineStyle: { color: "#f0f4ef" } },
        axisLabel: { ...label("#86a395"), hideOverlap: true,
          formatter: (value: number) => value.toLocaleString("ko-KR", { maximumFractionDigits: 0 }) } },
      visualMap: [{ type: "piecewise", show: false, dimension: 0, seriesIndex: 0,
        pieces: colorRuns.map(run => ({ gte: run.startKm, lte: run.endKm, color: PROFILE_SLOPE_COLORS[run.level] })),
        outOfRange: { color: NO_SLOPE_COLOR } }],
      series: [
        { id: "elevation", name: "고도", type: "line", data: elevationData, connectNulls: false, symbol: "none", smooth: .3, z: 3,
          lineStyle: { width: 3, cap: "round", join: "round" }, areaStyle: { opacity: .42 }, emphasis: { disabled: true },
          markArea: { silent: true, data: activeSteepSection ? [[
            { xAxis: activeSteepSection.startKm, itemStyle: { color: "rgba(229, 102, 74, 0.14)" } }, { xAxis: activeSteepSection.endKm },
          ]] : [] },
          markPoint: peak ? { silent: true, symbol: "circle", symbolSize: 7, itemStyle: { color: "#fff", borderColor: INK, borderWidth: 2 },
            label: { show: true, position: "left", distance: 6, formatter: formatProfileValue(peak.elevationMeters, "m", 0),
              color: INK, fontSize: 10, fontWeight: 700, fontFamily: FONT },
            data: [{ coord: [peak.distanceKm, peak.elevationMeters] }] } : undefined },
        { id: "elevation-selection", name: "선택 위치", type: "line", data: [[sample.distanceKm, sample.elevationMeters]],
          symbol: "circle", symbolSize: 12, silent: true, z: 6,
          itemStyle: { color: "#fff", borderColor: pointColor, borderWidth: 3, shadowColor: "rgba(0, 0, 0, 0.2)", shadowBlur: 5 },
          markLine: { silent: true, symbol: "none", lineStyle: { color: "#b5c6bc", type: "solid", width: 1 },
            label: { show: true, position: "end", formatter: formatProfileValue(sample.distanceKm, "km", 2), color: "#fff",
              backgroundColor: INK, padding: [3, 7], borderRadius: 8, fontSize: 10, fontFamily: FONT },
            data: [{ xAxis: sample.distanceKm }] } },
      ],
    }, { notMerge: true });
  }, [activeSteepSection, axes, colorRuns, elevationData, peak, sample, slope]);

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

  return <>
    <div className="course-profile-chart" role="slider" tabIndex={0} aria-label="코스 프로필 위치"
      aria-valuemin={0} aria-valuemax={distance} aria-valuenow={sample.distanceKm}
      aria-valuetext={formatProfileValue(sample.distanceKm, "km", 2)
        + ", 고도 " + formatProfileValue(sample.elevationMeters, "m")
        + ", 평균 경사 " + formatProfileValue(slope, "%") + ", " + profileSlopeDirection(slope)
        + (activeSteepSection ? ", 급경사 강조 구간" : "")}
      data-profile-index={selectedIndex}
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
    </div>
    {usedLevels.length > 0 && <ul className="course-profile-legend" aria-label="경사 색 범례">
      {usedLevels.map(level => <li key={level}>
        <span aria-hidden="true" style={{ background: PROFILE_SLOPE_COLORS[level] }} />
        {PROFILE_SLOPE_LEVEL_LABELS[level]}
      </li>)}
    </ul>}
  </>;
}

/** 맨 위 눈금이 둥근 값에서 끝나도록 5칸 이하가 되는 가장 작은 간격을 고른다. */
function elevationScale(low: number, high: number) {
  for (const interval of [50, 100, 200, 250, 500, 1000]) {
    const min = Math.max(0, Math.floor(low / interval) * interval), max = Math.ceil(high / interval) * interval;
    if ((max - min) / interval <= 5) return { min, max, interval };
  }
  return { min: Math.max(0, Math.floor(low / 1000) * 1000), max: Math.ceil(high / 1000) * 1000 };
}
