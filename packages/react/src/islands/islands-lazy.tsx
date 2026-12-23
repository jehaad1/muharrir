import type { NestedDocumentStore } from "@muharrir/core";
import { type ComponentType, lazy, Suspense, useSyncExternalStore } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import type { ChildEditor, NestedFrames } from "./islands.tsx";

interface IslandsProps {
  readonly Child: ChildEditor;
  readonly store?: NestedDocumentStore | undefined;
  readonly frames?: NestedFrames | undefined;
  readonly maxLive?: number | undefined;
}

const IslandsImpl = lazy(
  (): Promise<{ default: ComponentType<IslandsProps> }> =>
    import("./islands.tsx").then((m) => ({ default: m.Islands })),
);

/**
 * Loads the nested-editor layer the first time an island or nested block is rendered, so documents without any (the
 * common case) never download it.
 */
export function IslandsGate(props: IslandsProps): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const any = useSyncExternalStore(
    (cb) => editor.islands.subscribe(cb),
    () => editor.islands.list().length > 0,
    () => false,
  );
  if (!any) return null;
  return (
    <Suspense fallback={null}>
      <IslandsImpl {...props} />
    </Suspense>
  );
}
