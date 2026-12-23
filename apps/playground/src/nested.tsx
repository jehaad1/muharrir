import "@muharrir/styles/muharrir.css";
import { build, type JSONObject } from "@muharrir/core";
import { NestedEditorView, useNestedEditor } from "@muharrir/react";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page, Readout } from "./page.tsx";

const params = new URLSearchParams(location.search);
const rtl = params.has("rtl");
const note = (text: string): JSONObject => build.doc(build.p(build.text(text)));

function Frame({
  name,
  lazy,
  log,
}: {
  name: string;
  lazy: "visible" | "intent" | "eager";
  log: (line: string) => void;
}): React.JSX.Element {
  const [value, setValue] = useState<JSONObject>(() => note(`Note ${name}`));
  const nested = useNestedEditor({
    preset: "comment",
    value,
    lazy,
    locale: rtl ? "ar" : "en",
    onChange: (json) => {
      setValue(json);
      log(`${name}:change`);
    },
    onExit: (where) => log(`${name}:exit:${where}`),
  });
  useEffect(() => {
    if (params.has("diagnostics") && nested.editor) {
      window.__muharrir = { ...window.__muharrir, [name]: nested.editor };
    }
  }, [name, nested.editor]);
  return (
    <section className="pg-sheet pg-pad" aria-label={`Frame ${name}`}>
      <NestedEditorView nested={nested} label={`Note ${name}`} />
    </section>
  );
}

/** Three nested editors: `intent` (click/Enter), `eager`, and `visible` far below the fold. */
function App(): React.JSX.Element {
  const [lines, setLines] = useState<readonly string[]>([]);
  const log = (line: string): void => setLines((l) => [...l, line]);
  return (
    <Page title="Nested editors" dir={rtl ? "rtl" : "ltr"}>
      <Frame name="intent" lazy="intent" log={log} />
      <Frame name="eager" lazy="eager" log={log} />
      <div style={{ blockSize: "3000px" }} aria-hidden="true" />
      <Frame name="visible" lazy="visible" log={log} />
      <Readout label="Log">{lines.join(" ")}</Readout>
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
