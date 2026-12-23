import type { NoticeEvent } from "@muharrir/core";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorContext } from "../context/editor-context.tsx";

const SHOW_MS = 4500;

/**
 * Shows the editor's `notice` events (paste blocked, copy denied, content converted…) as a transient message.
 * It is itself the live region (`role=status`), so assistive technology hears it without a second announcement.
 */
export function Notices(): React.JSX.Element | null {
  const { editor, rootRef, portalHost } = useEditorContext();
  const [notice, setNotice] = useState<NoticeEvent | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = editor.on("notice", (n) => {
      // A media block that cannot load says so in place, with Retry: a toast would say it twice.
      if (n.code === "media.load-failed") return;
      const root = rootRef.current;
      if (root) setHost(portalHost(root).element);
      setNotice(n);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), SHOW_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [editor, rootRef, portalHost]);

  if (!notice || !host) return null;
  return createPortal(
    <div
      role="status"
      className="muharrir-toast"
      data-level={notice.level}
      dir={editor.dir}
      data-ready=""
    >
      {notice.message}
    </div>,
    host,
  );
}
