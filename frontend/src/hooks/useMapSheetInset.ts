import { useEffect, type RefObject } from "react";

type Options = { sheetSelector: string; containerSelector?: string };

/**
 * 시트를 끄는 동안이나 높이가 내용에 맞춰(auto) 바뀔 때도 지도 도구가 시트 바로 위에 머물도록,
 * 지도 영역 아래쪽부터 시트 위쪽까지의 실제 거리를 재서 `--map-sheet-inset`으로 둔다.
 */
export function useMapSheetInset(rootRef: RefObject<HTMLElement | null>, { sheetSelector, containerSelector }: Options) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    let sheet: HTMLElement | null = null;
    const update = () => {
      const current = root.querySelector<HTMLElement>(sheetSelector);
      if (current !== sheet) {
        if (sheet) resizeObserver.unobserve(sheet);
        sheet = current;
        if (sheet) resizeObserver.observe(sheet);
      }
      if (!sheet) return;
      const container = containerSelector ? root.querySelector<HTMLElement>(containerSelector) ?? root : root;
      const inset = Math.max(0, container.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top);
      root.style.setProperty("--map-sheet-inset", `${Math.round(inset)}px`);
    };
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(root);
    // 시트가 데이터를 받은 뒤 나타나는 화면도 있어 자식 변화가 생기면 다시 찾는다.
    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(root, { childList: true, subtree: true });
    update();
    return () => { resizeObserver.disconnect(); mutationObserver.disconnect(); root.style.removeProperty("--map-sheet-inset"); };
  }, [rootRef, sheetSelector, containerSelector]);
}
