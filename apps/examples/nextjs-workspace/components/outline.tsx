"use client";

import type { MuharrirEditor } from "@muharrir/core";
import { useEditorState } from "@muharrir/react";

interface Heading {
  readonly id: string;
  readonly level: number;
  readonly text: string;
}

const sameHeadings = (a: readonly Heading[], b: readonly Heading[]): boolean =>
  a.length === b.length &&
  a.every((h, i) => h.id === b[i]?.id && h.text === b[i]?.text && h.level === b[i]?.level);

/** Live outline: re-renders only when a heading changes (selector + equality, no per-keystroke render). */
export function Outline({ editor }: { editor: MuharrirEditor }): React.JSX.Element {
  const headings = useEditorState(
    editor,
    (e) =>
      e.blocks
        .list({ type: "heading" })
        .map((b) => ({ id: b.id, level: Number(b.attrs["level"] ?? 1), text: b.text })),
    sameHeadings,
  );
  return (
    <ul className="ws-outline" aria-label="Outline">
      {headings.map((h) => (
        <li key={h.id} style={{ paddingInlineStart: `${(h.level - 1) * 0.9}rem` }}>
          <button
            type="button"
            onClick={() => {
              const ref = editor.blocks.get(h.id as never);
              if (ref) editor.selection.set(ref.pos + 1);
              editor.focus();
            }}
          >
            {h.text || "Untitled"}
          </button>
        </li>
      ))}
      {headings.length === 0 ? <li className="ws-status">No headings yet</li> : null}
    </ul>
  );
}
