import { useEffect, type RefObject } from "react";

/** 휠을 한 번 굴릴 때 한 칸씩만 넘기도록, 이어지는 휠 입력은 이 시간 동안 묶는다(ms). */
const STEP_INTERVAL = 260;

/**
 * 가로로만 스크롤되는 목록(사진 줄, 후기 카드)에서 마우스 휠(세로)을 가로 이동으로 바꾼다.
 * - 휠 한 번에 카드 한 칸씩 넘긴다. scroll-snap이 걸린 목록에서도 제자리로 튕기지 않는다.
 * - 목록 끝에 닿았거나 트랙패드처럼 이미 가로로 미는 입력이면 건드리지 않는다(화면 세로 스크롤 · 기본 가로 스크롤).
 */
export function useWheelHorizontalScroll(ref: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const track = ref.current;
    if (!track || !enabled) return;
    let lastStepAt = 0;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY) || event.deltaY === 0) return;
      const direction = Math.sign(event.deltaY);
      const maxScroll = track.scrollWidth - track.clientWidth;
      if (maxScroll <= 1) return;
      if (direction < 0 && track.scrollLeft <= 1) return;
      if (direction > 0 && track.scrollLeft >= maxScroll - 1) return;
      event.preventDefault();
      const now = performance.now();
      if (now - lastStepAt < STEP_INTERVAL) return;
      lastStepAt = now;
      const first = track.firstElementChild as HTMLElement | null;
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      const step = first ? first.getBoundingClientRect().width + gap : track.clientWidth * 0.8;
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      track.scrollBy({ left: direction * step, behavior: reduceMotion ? "auto" : "smooth" });
    };
    track.addEventListener("wheel", onWheel, { passive: false });
    return () => track.removeEventListener("wheel", onWheel);
  }, [ref, enabled]);
}
