import muharrirCss from "virtual:muharrir-css-text";
import { build } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";

/**
 * Shadow DOM demo (`docs/internals/platforms.md §7`): the page below is hostile on purpose (a reset-everything sheet with `!important`
 * and a monospace font on every element); the editor lives in a shadow root with its own adopted stylesheet, so
 * none of it reaches the editor — and nothing of Muharrir's CSS leaks into the page.
 */
declare global {
  interface Window {
    __muharrir?: Record<string, import("@muharrir/core").MuharrirEditor>;
  }
}

const { p, h, text, marks, doc } = build;
const content = doc(
  h(1, text("Shadow heading")),
  p(
    text("Plain paragraph with "),
    text("bold", marks.bold()),
    text(" and a "),
    text("link", marks.link("https://example.com")),
    text("."),
  ),
  p(text("Second paragraph to select.")),
);

const style = document.createElement("style");
style.textContent = `
  * { margin: 0 !important; padding: 0 !important; font-family: monospace !important; color: rgb(200, 0, 0) !important; }
  h1, p, button { font-size: 11px !important; }
  body { padding: 16px !important; }
`;
document.head.append(style);

createRoot(document.getElementById("root") as HTMLElement).render(
  // as-ok: the page owns #root
  <StrictMode>
    <main>
      <p id="outside">Outside paragraph (hostile page style applies here).</p>
      <div id="editor-slot">
        <Editor
          preset="blocks"
          content={content}
          theme="light"
          shadow={{ styles: [muharrirCss] }}
          onReady={(e) => {
            window.__muharrir = { ...window.__muharrir, doc: e };
          }}
        />
      </div>
    </main>
  </StrictMode>,
);
