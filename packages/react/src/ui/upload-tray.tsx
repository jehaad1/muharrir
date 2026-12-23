import { useSyncExternalStore } from "react";
import { useEditor } from "../context/editor-context.tsx";
import { IconButton } from "./primitives.tsx";

/**
 * Progress for uploads in flight (U-25): one row per pending/failed upload with a cancel / retry action. Renders
 * nothing when idle. Also the live region that makes upload progress audible to assistive technology.
 * @example
 * ```tsx
 * import { UploadTray } from "@muharrir/react";
 *
 * export const Uploads = () => <UploadTray />;
 * ```
 */
export function UploadTray(): React.JSX.Element | null {
  const editor = useEditor();
  const records = useSyncExternalStore(
    (cb) => editor.uploads.subscribe(cb),
    () => editor.uploads.list(),
    () => editor.uploads.list(),
  );
  const active = records.filter((r) => r.status !== "done" && r.status !== "aborted");
  if (active.length === 0) return null;
  return (
    <div className="muharrir-upload-tray" role="status" aria-live="polite">
      {active.map((r) => (
        <div key={r.id} className="muharrir-upload-row" data-status={r.status}>
          <span className="muharrir-upload-name">{r.meta.name}</span>
          <progress
            max={r.total || 1}
            value={r.loaded}
            aria-label={`${editor.t.t("upload.uploading")} ${r.meta.name}`}
          />
          {r.status === "failed" ? (
            <IconButton
              icon="refresh"
              label={editor.t.t("upload.retry")}
              onClick={() => editor.uploads.retry(r.id)}
            />
          ) : null}
          <IconButton
            icon="x"
            label={editor.t.t("upload.cancel")}
            onClick={() => editor.uploads.cancel(r.id)}
          />
        </div>
      ))}
    </div>
  );
}
