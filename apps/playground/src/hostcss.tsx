import { build } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

/**
 * Host-CSS fixtures (`docs/internals/platforms.md §8`): the same editor under different host stylesheets, chosen with `?host=`:
 * `none` · `layered` (Tailwind v4-style preflight in `@layer base`) · `flat` (unlayered preflight: Tailwind v3,
 * normalize) · `meyer` (an unlayered "reset everything"). `?css=flat` loads `muharrir.flat.css` instead of the layered files.
 * The host stylesheet is loaded FIRST (as a real app's global CSS is), then Muharrir's.
 */
const params = new URLSearchParams(location.search);
const host = params.get("host") ?? "none";
const flat = params.get("css") === "flat";

if (host === "layered") await import("./host-css/preflight-layered.css");
if (host === "flat") await import("./host-css/preflight-flat.css");
if (host === "meyer") await import("./host-css/meyer-reset.css");
if (flat) {
  await import("virtual:muharrir-flat.css");
} else {
  await import("@muharrir/styles/muharrir.css");
}

const { p, h, ul, ol, tasks, quote, code, hr, text, marks, doc, node } = build;

const content = doc(
  h(1, text("Heading one")),
  h(2, text("Heading two")),
  p(
    text("A paragraph with "),
    text("bold", marks.bold()),
    text(", "),
    text("inline code", marks.code()),
    text(" "),
    text("em", marks.italic()),
    text(" "),
    text("u", marks.underline()),
    text(" "),
    text("s", marks.strike()),
    text(" and a "),
    text("link", marks.link("https://example.com")),
    text("."),
  ),
  ul([p(text("Bullet one"))], [p(text("Bullet two"))]),
  ol([p(text("Number one"))], [p(text("Number two"))]),
  tasks([true, text("Done")], [false, text("Todo")]),
  quote(p(text("A quotation"))),
  code("ts", "const answer = 42;"),
  hr(),
  node(
    "table",
    {},
    node(
      "tableRow",
      {},
      node("tableHeader", {}, p(text("H1"))),
      node("tableHeader", {}, p(text("H2"))),
    ),
    node("tableRow", {}, node("tableCell", {}, p(text("A"))), node("tableCell", {}, p(text("B")))),
  ),
);

declare global {
  interface Window {
    __ready?: boolean;
  }
}

createRoot(document.getElementById("root") as HTMLElement).render(
  // as-ok: the page owns #root
  <StrictMode>
    <main className="host-page">
      <div className="host-editor">
        <Editor preset="blocks" content={content} theme="light" bubble={false} />
      </div>
    </main>
  </StrictMode>,
);
window.__ready = true;
