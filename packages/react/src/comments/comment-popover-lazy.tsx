import { lazy, Suspense, useEffect, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import type { CommentTarget } from "./comment-popover.tsx";

const Popover = lazy(() =>
  import("./comment-popover.tsx").then((m) => ({ default: m.CommentComposerPopover })),
);

/**
 * The floating composer for "comment on the selection". Its chunk loads with the first request, which is handed over:
 * the event that asked for it is gone by the time the chunk has arrived.
 */
export function CommentComposerPopoverGate(): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const [first, setFirst] = useState<CommentTarget | null>(null);
  useEffect(() => editor.on("commentRequest", (e) => setFirst((prev) => prev ?? e)), [editor]);
  if (!first) return null;
  return (
    <Suspense fallback={null}>
      <Popover initial={first} />
    </Suspense>
  );
}
