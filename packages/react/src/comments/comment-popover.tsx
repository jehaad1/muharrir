import { useEffect, useMemo, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { createPositionService } from "../geometry/position-service.ts";
import { Popover } from "../ui/popover.tsx";
import { CommentComposer } from "./comment-composer.tsx";

/** The range a comment is asked for. */
export interface CommentTarget {
  readonly from: number;
  readonly to: number;
}

/**
 * The floating composer for "comment on the selection" (`Mod-Alt-m`, the toolbar button, the bubble). Opens on the
 * editor's `commentRequest` event, creates the thread through `editor.comments.create` and closes on success.
 */
export function CommentComposerPopover({
  initial = null,
}: {
  /** The request that loaded this chunk (its event has already been sent). */
  readonly initial?: CommentTarget | null;
}): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const [target, setTarget] = useState<CommentTarget | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const service = useMemo(
    () => createPositionService(() => (editor.isMounted ? editor.tiptap.view : null)),
    [editor],
  );
  useEffect(
    () =>
      editor.on("commentRequest", ({ from, to }) => {
        setError(null);
        setTarget({ from, to });
      }),
    [editor],
  );
  if (!editor.comments.store) return null;
  const close = (): void => {
    setTarget(null);
    editor.focus();
  };
  const anchor = target && editor.isMounted ? service.anchorFor(target.from, target.to) : null;
  return (
    <Popover
      open={target !== null}
      anchor={anchor}
      label={editor.t.t("comment.add")}
      placement="bottom-start"
      offset={8}
      onDismiss={() => setTarget(null)}
    >
      {target ? (
        <>
          <CommentComposer
            host={editor}
            placeholder={editor.t.t("comment.placeholder")}
            onCancel={close}
            onSubmit={async (body) => {
              const result = await editor.comments.create(body, { range: target });
              if (!result.ok) {
                setError(editor.t.t("comment.failed"));
                return false;
              }
              close();
              return true;
            }}
          />
          {error ? (
            <p role="alert" className="muharrir-comment-item__error">
              {error}
            </p>
          ) : null}
        </>
      ) : null}
    </Popover>
  );
}
