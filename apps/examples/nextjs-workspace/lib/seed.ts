import { build, type JSONObject } from "@muharrir/core";

const T = build.text;
const B = (s: string): JSONObject => T(s, build.mark("bold"));

/** The showcase document every new workspace starts with. */
export function seedDoc(): JSONObject {
  return build.doc(
    build.h(1, T("Welcome to the Muharrir workspace")),
    build.toc(),
    build.p(
      T("This page is a "),
      B("full document editor"),
      T(": drag blocks by the handle, press "),
      T("/"),
      T(" for the block menu, "),
      T("Ctrl/⌘+F"),
      T(" to find, and paste from Google Docs or Word."),
    ),
    build.h(2, T("Blocks")),
    build.callout(
      "tip",
      build.p(T("Callouts, toggles, columns, math and a table of contents are all blocks.")),
    ),
    build.toggle([T("A collapsible section")], build.p(T("Hidden until you open it."))),
    build.h(2, T("Lists and quotes")),
    build.node(
      "bulletList",
      {},
      build.node("listItem", {}, build.p(T("Lossless JSON, HTML and Markdown"))),
      build.node("listItem", {}, build.p(T("Accurate positions, RTL and dark mode"))),
    ),
    build.quote(build.p(T("Simple things should be simple; hard things possible."))),
    build.h(2, T("العربية")),
    build.p(T("يتبع اتجاه النص المحتوى تلقائيًا: اكتب بالعربية وجرّب.")),
    build.mathBlock("e^{i\\pi} + 1 = 0"),
  );
}
