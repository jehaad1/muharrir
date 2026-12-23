import { useLayoutEffect } from "react";

/**
 * Keep a sideways-scrolling row of buttons from cutting one in half: the row is as wide as the whole buttons that fit in
 * the room it is given, and its end has just enough padding for a button to start exactly at the edge there too (with
 * `scroll-snap` in the CSS for everything in between). Works in both directions: every distance is from the start edge.
 *
 * @param row The scroller; its parent is the flex container that decides the room.
 * @param key Changes when the row shows other buttons.
 * @since 1.0.0
 */
export function useWholeItems(row: HTMLElement | null, key: string): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the buttons in the row
  useLayoutEffect(() => {
    if (!row) return;
    // Other buttons: from the first one again (scroll snapping would keep whichever was at the edge before).
    row.scrollLeft = 0;
    const measure = (): void => {
      row.style.maxInlineSize = "";
      row.style.paddingInlineEnd = "";
      const room = row.clientWidth;
      const total = row.scrollWidth;
      if (total <= room + 1) return;
      const box = row.getBoundingClientRect();
      const rtl = getComputedStyle(row).direction === "rtl";
      const scrolled = Math.abs(row.scrollLeft);
      const buttons = [...row.querySelectorAll("button")].map((b) => {
        const r = b.getBoundingClientRect();
        const start = (rtl ? box.right - r.right : r.left - box.left) + scrolled;
        return { start, end: start + r.width };
      });
      const width = buttons.reduce((w, b) => (b.end <= room ? Math.max(w, b.end) : w), 0);
      if (width === 0) return;
      const last = total - width;
      const start = buttons.find((b) => b.start >= last - 0.5)?.start ?? last;
      row.style.maxInlineSize = `${width}px`;
      row.style.paddingInlineEnd = `${start - last}px`;
    };
    measure();
    if (typeof ResizeObserver === "undefined" || !row.parentElement) return;
    const observer = new ResizeObserver(measure);
    observer.observe(row.parentElement);
    return () => observer.disconnect();
  }, [row, key]);
}
