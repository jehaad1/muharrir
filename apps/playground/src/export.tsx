import "@muharrir/styles/muharrir.css";
import { build, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { fromDocx, tableToCsv, toDocx } from "@muharrir/export";
import { Button, Editor } from "@muharrir/react";
import { StrictMode, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

declare global {
  interface Window {
    __muharrir?: Record<string, MuharrirEditor>;
    __exported?: { bytes: number; losses: string[] };
  }
}

const { doc, p, h, ul, ol, text, marks } = build;
const content = doc(
  h(1, text("Export demo")),
  p(
    text("A paragraph with "),
    text("bold", marks.bold()),
    text(" and a "),
    text("link", marks.link("https://example.com")),
    text("."),
  ),
  ul([p(text("one"))], [p(text("two"))]),
  ol([p(text("first"))], [p(text("second"))]),
  p(text("فقرة عربية.")),
  {
    type: "table",
    content: [
      {
        type: "tableRow",
        content: [
          { type: "tableHeader", content: [p(text("Name"))] },
          { type: "tableHeader", content: [p(text("Qty"))] },
        ],
      },
      {
        type: "tableRow",
        content: [
          { type: "tableCell", content: [p(text("Apple"))] },
          { type: "tableCell", content: [p(text("3"))] },
        ],
      },
    ],
  },
);

function App(): React.JSX.Element {
  const editor = useRef<MuharrirEditor | null>(null);
  const [status, setStatus] = useState("");
  const roundTrip = async (): Promise<void> => {
    const e = editor.current;
    if (!e) return;
    const out = toDocx(e.getJSON(), { title: "Export demo" });
    window.__exported = { bytes: out.bytes.length, losses: out.report.losses.map((l) => l.type) };
    const back = await fromDocx(out.bytes);
    e.setContent(back.json as JSONObject);
    setStatus(`docx ${out.bytes.length} bytes → ${e.getText().length} chars`);
  };
  const csv = (): void => {
    const e = editor.current;
    const table = (e?.getJSON()["content"] as JSONObject[] | undefined)?.find(
      (n) => n["type"] === "table",
    );
    setStatus(table ? tableToCsv(table) : "no table");
  };
  return (
    <Page
      title="Export"
      controls={
        <>
          <Button variant="outline" onClick={() => void roundTrip()}>
            Round-trip through DOCX
          </Button>
          <Button variant="outline" onClick={csv}>
            Table as CSV
          </Button>
        </>
      }
    >
      <div className="pg-section pg-doc">
        <Editor
          preset="document"
          content={content}
          onReady={(e) => {
            editor.current = e;
            window.__muharrir = { ...window.__muharrir, doc: e };
          }}
        />
      </div>
      <output className="pg-out" aria-label="status">
        {status}
      </output>
    </Page>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  // as-ok: the page owns #root
  <StrictMode>
    <App />
  </StrictMode>,
);
