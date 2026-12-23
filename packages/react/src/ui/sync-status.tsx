import type { MuharrirEditor, SyncStatus } from "@muharrir/core";
import { useEffect, useSyncExternalStore } from "react";
import { useEditorContext } from "../context/editor-context.tsx";

const NO_STATUS = { subscribe: () => () => undefined, getSnapshot: () => 0 } as const;

/**
 * Live sync state of an editor (`null` when it has no sync adapter).
 * @example
 * ```tsx
 * import { useEditor, useSyncStatus } from "@muharrir/react";
 *
 * export const State = () => <span>{useSyncStatus(useEditor())?.status}</span>;
 * ```
 */
export function useSyncStatus(
  editor: MuharrirEditor,
): { readonly status: SyncStatus; readonly pending: number; readonly locked: boolean } | null {
  const sync = editor.sync;
  const status = useSyncExternalStore(
    sync?.status.subscribe ?? NO_STATUS.subscribe,
    sync?.status.getSnapshot ?? (() => "synced" as SyncStatus),
    () => "synced" as SyncStatus,
  );
  const pending = useSyncExternalStore(
    sync?.pending.subscribe ?? NO_STATUS.subscribe,
    sync?.pending.getSnapshot ?? NO_STATUS.getSnapshot,
    () => 0,
  );
  const mode = useSyncExternalStore(
    (cb) => editor.subscribe(cb),
    () => editor.mode,
    () => editor.mode,
  );
  return sync ? { status, pending, locked: mode === "readOnly" || mode === "locked" } : null;
}

/**
 * Ask the browser to confirm leaving while changes are not yet acknowledged by the sync backend.
 * @example
 * ```tsx
 * import { useEditor, useUnsyncedGuard } from "@muharrir/react";
 *
 * export function Guard() {
 *   useUnsyncedGuard(useEditor());
 *   return null;
 * }
 * ```
 */
export function useUnsyncedGuard(editor: MuharrirEditor): void {
  useEffect(() => {
    const sync = editor.sync;
    if (!sync) return;
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (sync.pending.getSnapshot() === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editor]);
}

/**
 * "Saving… / All changes saved / Offline" with the number of unsynced changes. Polite live region; renders nothing
 * for an editor without a sync adapter.
 * @example
 * ```tsx
 * import { SyncStatusIndicator } from "@muharrir/react";
 *
 * export const Header = () => <header><SyncStatusIndicator /></header>;
 * ```
 */
export function SyncStatusIndicator(): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const state = useSyncStatus(editor);
  if (!state) return null;
  const { status, pending } = state;
  const t = editor.t;
  const label =
    status === "offline"
      ? t.t("sync.offline")
      : status === "connecting"
        ? t.t("sync.connecting")
        : status === "syncing" || pending > 0
          ? t.t("sync.syncing")
          : t.t("sync.synced");
  return (
    <div className="muharrir-sync" role="status" aria-live="polite" data-state={status}>
      <span className="muharrir-sync__dot" aria-hidden="true" />
      <span>{label}</span>
      {pending > 0 ? (
        <span className="muharrir-sync__pending">{t.t("sync.pending", { count: pending })}</span>
      ) : null}
      {state.locked ? <span className="muharrir-sync__locked">{t.t("sync.readOnly")}</span> : null}
    </div>
  );
}
