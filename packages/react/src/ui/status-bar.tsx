import type { A11yIssue, MuharrirEditor } from "@muharrir/core";
import { useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { SyncStatusIndicator } from "./sync-status.tsx";

/** Word and character counts of plain text (locale-aware segmentation where the runtime provides it). */
export function countText(text: string, locale?: string): { words: number; characters: number } {
  const trimmed = text.trim();
  if (trimmed === "") return { words: 0, characters: 0 };
  const Segmenter = (
    Intl as unknown as {
      Segmenter?: new (
        l?: string,
        o?: { granularity: string },
      ) => { segment(s: string): Iterable<{ isWordLike?: boolean }> };
    }
  ).Segmenter;
  let words = 0;
  if (Segmenter) {
    for (const seg of new Segmenter(locale, { granularity: "word" }).segment(trimmed))
      if (seg.isWordLike) words++;
  } else {
    words = trimmed.split(/\s+/).length;
  }
  let characters = 0;
  const graphemes = Segmenter
    ? new Segmenter(locale, { granularity: "grapheme" }).segment(text)
    : null;
  if (graphemes) for (const _ of graphemes) characters++;
  else characters = [...text].length;
  return { words, characters };
}

/**
 * `read()`, again once the document settles, never on the keystroke path. The document itself is compared, not
 * `editor.version`: content the host loads without `emit` is no change to save, but it is another text.
 */
function useSettled<T>(editor: MuharrirEditor, read: () => T, delayMs: number): T {
  const latest = useRef(read);
  latest.current = read;
  const [value, setValue] = useState(read);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let doc = editor.tiptap.state.doc;
    const off = editor.subscribe(() => {
      if (editor.tiptap.state.doc === doc) return; // selection-only transaction
      doc = editor.tiptap.state.doc;
      clearTimeout(timer);
      timer = setTimeout(() => setValue(latest.current()), delayMs);
    });
    setValue(latest.current());
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [editor, delayMs]);
  return value;
}

/** Debounced words/characters. Recomputed only after the document settles, never on the keystroke path. */
export function useCounts(
  editor: MuharrirEditor,
  delayMs = 300,
): { words: number; characters: number } {
  return useSettled(editor, () => countText(editor.getText(), editor.locale), delayMs);
}

/** Accessibility lint count, recomputed only after the document settles (same cadence as the counts). */
export function useA11yIssues(editor: MuharrirEditor, delayMs = 600): readonly A11yIssue[] {
  return useSettled(editor, () => editor.diagnostics.a11y(), delayMs);
}

/**
 * Footer with live counts (announced politely; localized plurals).
 * @example
 * ```tsx
 * import { StatusBar } from "@muharrir/react";
 *
 * export const Footer = () => <footer><StatusBar /></footer>;
 * ```
 */
export function StatusBar(): React.JSX.Element {
  const { editor, classNames } = useEditorContext();
  const { words, characters } = useCounts(editor);
  const issues = useA11yIssues(editor);
  const t = editor.t;
  const kinds = [...new Set(issues.map((i) => i.code))];
  const required = issues.some((i) => i.required);
  return (
    <div
      className={["muharrir-status", classNames?.statusBar].filter(Boolean).join(" ")}
      role="status"
      aria-live="polite"
      translate="no"
    >
      <span>{t.t("status.words", { count: words })}</span>
      <span>{t.t("status.characters", { count: characters })}</span>
      {issues.length > 0 ? (
        <span
          className="muharrir-status__a11y"
          data-required={required ? "" : undefined}
          title={[
            ...kinds.map((k) => t.t(`a11y.${k}`)),
            ...(required ? [t.t("a11y.required")] : []),
          ].join(" · ")}
        >
          {t.t("status.a11y", { count: issues.length })}
        </span>
      ) : null}
      {editor.sync ? <SyncStatusIndicator /> : null}
    </div>
  );
}
