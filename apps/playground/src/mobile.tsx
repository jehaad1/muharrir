import "@muharrir/styles/muharrir.css";
import "./app.css";
import { build, type MuharrirEditor } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

declare global {
  interface Window {
    __muharrir?: Record<string, MuharrirEditor>;
  }
}

const params = new URLSearchParams(location.search);
const rtl = params.get("rtl") !== null;
const dark = params.get("dark") !== null;

const filler = (n: number): ReturnType<typeof build.p>[] =>
  Array.from({ length: n }, (_, i) =>
    build.p(
      build.text(
        rtl
          ? `فقرة رقم ${i + 1} من المستند: نص عربي طويل بما يكفي ليملأ السطر ويتجاوزه إلى سطر ثانٍ على الشاشة الصغيرة.`
          : `Paragraph ${i + 1}: enough text to fill a line on a phone and wrap onto a second one for scrolling.`,
      ),
    ),
  );

const content = build.doc(
  build.h(1, build.text(rtl ? "ملاحظات الهاتف" : "Phone notes")),
  build.p(build.text(rtl ? "اضغط هنا لتبدأ الكتابة." : "Tap here and start typing.")),
  build.ul([build.p(build.text("One"))], [build.p(build.text("Two"))]),
  build.node(
    "table",
    {},
    build.node(
      "tableRow",
      {},
      build.node("tableCell", {}, build.p(build.text("A1"))),
      build.node("tableCell", {}, build.p(build.text("B1"))),
    ),
    build.node(
      "tableRow",
      {},
      build.node("tableCell", {}, build.p(build.text("A2"))),
      build.node("tableCell", {}, build.p(build.text("B2"))),
    ),
  ),
  ...filler(30),
);

/** Mobile playground: the MobileToolbar forced on (the emulated device is coarse anyway), long document to scroll. */
function App(): React.JSX.Element {
  return (
    <main
      className="pg-shell muharrir-root"
      data-muharrir-theme={dark ? "dark" : "light"}
      lang={rtl ? "ar" : "en"}
      dir={rtl ? "rtl" : "ltr"}
    >
      <div className="pg-doc">
        <Editor
          preset="blocks"
          content={content}
          locale={rtl ? "ar" : "en"}
          theme={dark ? "dark" : "light"}
          mobileToolbar
          onReady={(e) => {
            window.__muharrir = { ...window.__muharrir, doc: e };
          }}
        />
      </div>
    </main>
  );
}

const container = document.getElementById("root");
if (container)
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
