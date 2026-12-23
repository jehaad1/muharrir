"use client";

import { build, type JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useState } from "react";

const INITIAL: JSONObject = build.doc(
  build.p(
    build.text("Hello "),
    build.text("Muharrir", build.mark("bold")),
    build.text(": select some text to format it."),
  ),
);

/** The whole integration: `<Editor preset="mini" />` plus a live Markdown view. */
export function MiniEditor(): React.JSX.Element {
  const [markdown, setMarkdown] = useState("");
  return (
    <>
      <Editor
        preset="mini"
        content={INITIAL}
        onReady={(editor) => setMarkdown(editor.getMarkdown().output)}
        onChange={(change) => setMarkdown(change.getMarkdown())}
      />
      <h2>Markdown</h2>
      <pre data-testid="markdown">{markdown}</pre>
    </>
  );
}
