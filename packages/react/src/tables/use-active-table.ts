import type { MuharrirEditor } from "@muharrir/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { readTableGrid, type TableGrid, tablePosOf } from "../geometry/table-grid.ts";

const LEAVE_MS = 350;

const sameLines = (a: readonly { start: number; size: number }[], b: typeof a): boolean =>
  a.length === b.length && a.every((l, i) => l.start === b[i]?.start && l.size === b[i]?.size);

/** Same measured grid (so an idle re-measure does not re-render). */
function sameGrid(a: TableGrid | null, b: TableGrid | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.left === b.left &&
    a.right === b.right &&
    a.top === b.top &&
    a.bottom === b.bottom &&
    a.rtl === b.rtl &&
    sameLines(a.cols, b.cols) &&
    sameLines(a.rows, b.rows)
  );
}

/**
 * The table the grips belong to: the one under the pointer (with a short grace period so the pointer can travel to a
 * grip that sits outside the table), else the one holding the selection. Also measures it, and re-measures on scroll,
 * resize and document changes.
 */
export function useActiveTable(
  editor: MuharrirEditor,
  selectedTablePos: number | null,
  revision: number,
  initial: Element | null = null,
): {
  readonly tablePos: number | null;
  readonly grid: TableGrid | null;
  readonly hold: (held: boolean) => void;
  readonly remeasure: () => void;
} {
  const { rootRef } = useEditorContext();
  const [hovered, setHovered] = useState<number | null>(() =>
    initial ? tablePosOf(editor, initial) : null,
  );
  const [grid, setGrid] = useState<TableGrid | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const tablePos = hovered ?? selectedTablePos;

  useEffect(() => {
    const dom = rootRef.current;
    if (!dom) return;
    const clear = (): void => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
    const move = (e: PointerEvent): void => {
      if (e.pointerType === "touch" || !(e.target instanceof Element)) return;
      const pos = tablePosOf(editor, e.target);
      if (pos !== null) {
        clear();
        setHovered((cur) => (cur === pos ? cur : pos));
      }
    };
    const leave = (): void => {
      clear();
      timer.current = setTimeout(() => {
        if (!held.current) setHovered(null);
      }, LEAVE_MS);
    };
    dom.addEventListener("pointermove", move);
    dom.addEventListener("pointerleave", leave);
    return () => {
      clear();
      dom.removeEventListener("pointermove", move);
      dom.removeEventListener("pointerleave", leave);
    };
  }, [editor, rootRef]);

  const measure = useCallback((): void => {
    const next = tablePos === null ? null : readTableGrid(editor, tablePos);
    setGrid((cur) => (sameGrid(cur, next) ? cur : next));
  }, [editor, tablePos]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the document changes (revision)
  useEffect(() => {
    measure();
    const win = rootRef.current?.ownerDocument.defaultView ?? null;
    if (!win || tablePos === null) return;
    let frame = 0;
    const again = (): void => {
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(measure);
    };
    win.addEventListener("scroll", again, true);
    win.addEventListener("resize", again);
    return () => {
      win.cancelAnimationFrame(frame);
      win.removeEventListener("scroll", again, true);
      win.removeEventListener("resize", again);
    };
  }, [measure, rootRef, tablePos, revision]);

  const hold = useCallback((v: boolean): void => {
    held.current = v;
    if (v && timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  return { tablePos, grid, hold, remeasure: measure };
}
