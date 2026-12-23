import { useEffect, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { DuePopoverGate } from "../lazy/gates.tsx";

/**
 * Always on, and tiny: a click or a tap on a due chip opens its date popover (the popover is a chunk of its own,
 * fetched on the first click). Read-only editors keep their chips closed.
 */
export function DueChipClicks(): React.JSX.Element | null {
  const { editor, rootRef } = useEditorContext();
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onClick = (e: MouseEvent): void => {
      const chip = e.target instanceof Element ? e.target.closest(".muharrir-due") : null;
      if (!chip || !editor.isMounted || !editor.isEditable) return;
      setAt(editor.tiptap.view.posAtDOM(chip, 0));
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [editor, rootRef]);
  return at === null ? null : <DuePopoverGate at={at} onClose={() => setAt(null)} />;
}
