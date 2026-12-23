"use client";

import type { MuharrirEditor } from "@muharrir/core";
import { useEffect, useState } from "react";

type Tab = "markdown" | "html" | "json" | "health";

/**
 * Developer inspector: the document in every format plus `diagnose()`. Serialization is lazy and debounced by the
 * editor's change scheduler, so it never runs on the keystroke path.
 */
export function Inspector({ editor }: { editor: MuharrirEditor }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>("markdown");
  const [text, setText] = useState("");
  useEffect(() => {
    const render = (): void => {
      if (tab === "markdown") setText(editor.getMarkdown().output);
      else if (tab === "html") setText(editor.getHTML());
      else if (tab === "json") setText(JSON.stringify(editor.getJSON(), null, 2));
      else setText(JSON.stringify(editor.diagnostics.diagnose(), null, 2));
    };
    render();
    return editor.on("change", render);
  }, [editor, tab]);
  return (
    <div>
      <div role="tablist" aria-label="Output format" style={{ display: "flex", gap: "0.3rem" }}>
        {(["markdown", "html", "json", "health"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <h3>{tab === "health" ? "diagnose()" : `Live ${tab}`}</h3>
      <pre data-testid="inspector-output">{text}</pre>
    </div>
  );
}
