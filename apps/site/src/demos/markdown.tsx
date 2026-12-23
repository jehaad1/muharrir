import type { MuharrirEditor } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useState } from "react";
import { type DemoProps, LETTER } from "./_content.ts";

const FORMATS = ["Markdown", "HTML", "JSON"] as const;

export default function Markdown({ lang, theme }: DemoProps) {
  const [format, setFormat] = useState<(typeof FORMATS)[number]>("Markdown");
  const [output, setOutput] = useState({ Markdown: "", HTML: "", JSON: "" });
  const [editor, setEditor] = useState<MuharrirEditor>();
  const read = (from = editor) => {
    if (!from) return;
    setOutput({
      Markdown: from.getMarkdown().output,
      HTML: from.getHTML(),
      JSON: JSON.stringify(from.getJSON(), null, 2),
    });
  };
  const start = (ready: MuharrirEditor) => {
    setEditor(ready);
    read(ready);
  };
  return (
    <div className="demo-pair">
      <Editor
        preset="blocks"
        frame="none"
        toolbar={false}
        content={LETTER[lang]}
        locale={lang}
        theme={theme}
        onReady={start}
        onChange={() => read()}
      />
      <div className="demo-output" dir="ltr">
        <div className="demo-choice">
          {FORMATS.map((f) => (
            <button key={f} type="button" aria-pressed={f === format} onClick={() => setFormat(f)}>
              {f}
            </button>
          ))}
        </div>
        <pre>{output[format]}</pre>
      </div>
    </div>
  );
}
