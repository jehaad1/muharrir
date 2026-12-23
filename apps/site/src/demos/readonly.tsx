import { Editor } from "@muharrir/react";
import { useState } from "react";
import { type DemoProps, LETTER } from "./_content.ts";

export default function ReadOnly({ lang, theme }: DemoProps) {
  const [locked, setLocked] = useState(true);
  return (
    <>
      <div className="demo-choice">
        <button type="button" aria-pressed={locked} onClick={() => setLocked(!locked)}>
          {lang === "ar" ? "للقراءة فقط" : "Read only"}
        </button>
      </div>
      <Editor
        preset="article"
        frame="none"
        toolbar
        mode={locked ? "readOnly" : "edit"}
        content={LETTER[lang]}
        locale={lang}
        theme={theme}
      />
    </>
  );
}
