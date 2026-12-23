import type { RecoveryInfo } from "@muharrir/core";
import { useEffect, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";

/** "We recovered unsaved changes from …": Restore / Dismiss (`editor.recovery`, docs/internals/stores.md §4). Never auto-applies. */
export function RecoveryBanner(): React.JSX.Element | null {
  const { editor, announce } = useEditorContext();
  const [info, setInfo] = useState<RecoveryInfo | null>(editor.recovery.pending);
  useEffect(() => {
    setInfo(editor.recovery.pending);
    return editor.on("recovery", setInfo);
  }, [editor]);
  if (!info) return null;
  const time = new Intl.DateTimeFormat(editor.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(info.at);
  return (
    <div role="status" className="muharrir-banner" data-kind="recovery">
      <span>{editor.t.t("journal.recovered", { time })}</span>
      <button
        type="button"
        className="muharrir-button"
        onClick={() =>
          void editor.recovery.restore().then((ok) => {
            if (ok) {
              setInfo(null);
              announce(editor.t.t("journal.restore"));
            }
          })
        }
      >
        {editor.t.t("journal.restore")}
      </button>
      <button
        type="button"
        className="muharrir-button"
        onClick={() => void editor.recovery.discard().then(() => setInfo(null))}
      >
        {editor.t.t("journal.dismiss")}
      </button>
    </div>
  );
}

/** Shown when the engine fell back to read-only safe mode: the content is preserved and can be copied out. */
export function SafeModeBanner(): React.JSX.Element | null {
  const { editor } = useEditorContext();
  if (!editor.safeMode) return null;
  return (
    <div role="alert" className="muharrir-banner" data-kind="safe-mode">
      <strong>{editor.t.t("safe.title")}</strong>
      <span>{editor.t.t("safe.body")}</span>
      <button
        type="button"
        className="muharrir-button"
        onClick={() => {
          const raw = JSON.stringify(editor.diagnostics.rawContent() ?? editor.getJSON(), null, 2);
          void navigator.clipboard?.writeText(raw);
        }}
      >
        {editor.t.t("safe.copy")}
      </button>
    </div>
  );
}
