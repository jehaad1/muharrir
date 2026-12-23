import { type ComponentType, lazy, Suspense, useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { useEditorState } from "../hooks/use-editor-state.ts";

const TableGrips = lazy(
  (): Promise<{ default: ComponentType<{ hoverTarget: Element | null }> }> =>
    import("./table-grips.tsx").then((m) => ({ default: m.TableGrips })),
);

/**
 * Loads the table grips the first time a table is touched (selection inside one, or the pointer over one), so
 * editors without tables — and the first paint of those with — never pay for them.
 */
export function TableGripsGate(): React.JSX.Element | null {
  const { editor, rootRef } = useEditorContext();
  const inTable = useEditorState(editor, (e) => e.selection.table() !== null, Object.is);
  const [seen, setSeen] = useState(false);
  const first = useRef<Element | null>(null);
  useEffect(() => {
    const dom = rootRef.current;
    if (seen || !dom) return;
    const move = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest("table")) {
        first.current = e.target;
        setSeen(true);
      }
    };
    dom.addEventListener("pointermove", move);
    return () => dom.removeEventListener("pointermove", move);
  }, [rootRef, seen]);
  if (!seen && !inTable) return null;
  return (
    <Suspense fallback={null}>
      <TableGrips hoverTarget={first.current} />
    </Suspense>
  );
}
