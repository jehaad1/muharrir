import "@muharrir/styles/muharrir.css";
import { build } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

const params = new URLSearchParams(location.search);
const rtl = params.has("rtl");

/** `?readonly` shows the watermark slot; `?always` shows it while editing too. Images need alt text (`requireAlt`). */
function App(): React.JSX.Element {
  const readonly = params.has("readonly");
  const content = build.doc(
    build.h(1, build.text("Compliance options")),
    build.p(build.text("An image without alternative text follows.")),
    build.node("image", { src: "https://example.com/cat.png" }, build.text("A cat")),
    build.p(build.text("Closing paragraph.")),
  );
  return (
    <Page title="Confidential document" dir={rtl ? "rtl" : "ltr"}>
      <Editor
        preset="blocks"
        content={content}
        locale={rtl ? "ar" : "en"}
        mode={readonly ? "readOnly" : "edit"}
        statusBar
        features={{ image: { requireAlt: true } }}
        watermark="Confidential: jane@acme.com"
        watermarkWhen={params.has("always") ? "always" : "readonly"}
      />
    </Page>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
