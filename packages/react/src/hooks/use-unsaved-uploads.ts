import type { MuharrirEditor } from "@muharrir/core";
import { useEffect } from "react";

/** Ask the browser to confirm leaving while uploads are in flight (EC-MED-16). */
export function useUnsavedUploadsGuard(editor: MuharrirEditor): void {
  useEffect(() => {
    if (!editor.uploads.enabled) return;
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (editor.uploads.pending() === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editor]);
}
