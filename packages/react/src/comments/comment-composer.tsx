import { build, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { useEffect, useRef, useState } from "react";
import { EditorContent } from "../components/editor-content.tsx";
import { EditorProvider } from "../context/editor-provider.tsx";
import { useCreateEditor } from "../hooks/use-create-editor.ts";
import { Button } from "../ui/primitives.tsx";

/** Props of {@link CommentComposer}. */
export interface CommentComposerProps {
  /** The editor the comment is about (labels, locale, direction). */
  readonly host: MuharrirEditor;
  /** Persist the comment; resolve `false` to keep the draft (it failed). */
  readonly onSubmit: (
    body: JSONObject,
  ) => Promise<boolean | undefined> | boolean | undefined | undefined;
  readonly onCancel?: () => void;
  readonly placeholder?: string;
  readonly submitLabel?: string;
  /** Start from this body (editing a comment). */
  readonly initial?: JSONObject;
  readonly autoFocus?: boolean;
}

/**
 * A `comment`-preset editor with Submit / Cancel. `Mod-Enter` submits, `Esc` cancels. The draft survives a failed
 * submit (the host shows the error), never an empty one.
 * @example
 * ```tsx
 * import { CommentComposer } from "@muharrir/react";
 *
 * export const Reply = () => (
 *   <CommentComposer
 *     host={editor}
 *     onSubmit={(body) => {
 *       save(body);
 *       return true;
 *     }}
 *   />
 * );
 * ```
 */
export function CommentComposer({
  host,
  onSubmit,
  onCancel,
  placeholder,
  submitLabel,
  initial,
  autoFocus = true,
}: CommentComposerProps): React.JSX.Element {
  const editor = useCreateEditor(
    {
      preset: "comment",
      locale: host.locale,
      ...(placeholder ? { placeholder } : {}),
      ...(initial ? { content: initial } : {}),
    },
    [],
  );
  const [empty, setEmpty] = useState(() => editor.isEmpty());
  const [busy, setBusy] = useState(false);
  useEffect(() => editor.on("change", () => setEmpty(editor.isEmpty())), [editor]);
  useEffect(() => {
    if (autoFocus) editor.focus("end");
  }, [editor, autoFocus]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const submit = async (): Promise<void> => {
    if (busy || editor.isEmpty()) return;
    setBusy(true);
    try {
      const kept = await onSubmit(editor.getJSON({ compact: false }));
      if (kept !== false && alive.current) editor.setContent(build.doc(build.p()));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <EditorProvider
      editor={editor}
      className="muharrir-composer"
      onKeyDownCapture={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void submit();
        } else if (e.key === "Escape" && onCancel) {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <EditorContent editor={editor} className="muharrir-composer__input" />
      <div className="muharrir-composer__actions">
        {onCancel ? <Button onClick={onCancel}>{host.t.t("comment.cancel")}</Button> : null}
        <Button
          variant="primary"
          disabled={empty || busy}
          aria-disabled={empty || busy}
          onClick={() => void submit()}
        >
          {submitLabel ?? host.t.t("comment.submit")}
        </Button>
      </div>
    </EditorProvider>
  );
}
