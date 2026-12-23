import { useCallback } from "react";
import { Editor } from "../components/editor.tsx";
import { StaticBody } from "../components/static-body.tsx";
import type { NestedEditor } from "./use-nested-editor.ts";

const EMPTY = { type: "doc", content: [{ type: "paragraph" }] } as const;

/** Props of {@link NestedEditorView}. */
export interface NestedEditorViewProps {
  readonly nested: NestedEditor;
  /** Accessible name of the not-yet-created editor (the live one names itself). */
  readonly label: string;
  readonly className?: string;
}

/**
 * Renders a {@link NestedEditor}: the static document while idle (activates on click or Enter), the real editor
 * once created. Implements the island hand-off (`docs/internals/nested-editors.md §4`) so hosts do not: events stay inside, `Esc` and the
 * edges (`↑`/`←` at the start, `↓`/`→` at the end, logical in RTL) flush the child and call `onExit` synchronously.
 *
 * @example
 * <NestedEditorView nested={nested} label="Note" />
 * @since 1.0.0
 */
export function NestedEditorView({
  nested,
  label,
  className,
}: NestedEditorViewProps): React.JSX.Element {
  const { options, status, editor, hostRef, register } = nested;
  const onReady = useCallback((e: Parameters<typeof register>[0]) => register(e), [register]);
  const value = options.value ?? EMPTY;
  const classes = ["muharrir-nested", className].filter(Boolean).join(" ");

  const onKeyDownCapture = (e: React.KeyboardEvent): void => {
    const child = editor;
    if (!child || e.nativeEvent.isComposing || e.defaultPrevented) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      child.flush();
      options.onExit?.("escape");
      return;
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const edge = child.selection.edge();
    const rtl = child.dir === "rtl";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const atStart = edge === "start" || edge === "both";
    const atEnd = edge === "end" || edge === "both";
    if ((e.key === "ArrowUp" || e.key === back) && atStart) {
      e.preventDefault();
      e.stopPropagation();
      child.flush();
      options.onExit?.("before");
    } else if ((e.key === "ArrowDown" || e.key === forward) && atEnd) {
      e.preventDefault();
      e.stopPropagation();
      child.flush();
      options.onExit?.("after");
    }
  };

  if (status === "idle")
    return (
      // biome-ignore lint/a11y/useSemanticElements: a textbox-like surface that opens an editor, not an <input>
      <div
        ref={hostRef}
        className={`muharrir-root ${classes}`}
        data-status="idle"
        role="textbox"
        aria-label={label}
        aria-multiline="true"
        aria-readonly={options.mode !== undefined && options.mode !== "edit" ? true : undefined}
        tabIndex={0}
        onClick={() => nested.mount({ focus: true })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            nested.mount({ focus: true });
          }
        }}
      >
        <StaticBody
          content={value}
          preset={options.preset ?? "comment"}
          {...(options.locale ? { lang: options.locale } : {})}
        />
      </div>
    );
  return (
    <div
      ref={hostRef}
      className={classes}
      data-status="mounted"
      onKeyDownCapture={onKeyDownCapture}
    >
      <Editor
        preset={options.preset ?? "comment"}
        content={value}
        frame="none"
        {...(options.locale ? { locale: options.locale } : {})}
        {...(options.mode ? { mode: options.mode } : {})}
        onReady={onReady}
      />
    </div>
  );
}
