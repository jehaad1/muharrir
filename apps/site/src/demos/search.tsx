import type { MuharrirEditor } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useState } from "react";
import { type DemoProps, doc, p } from "./_content.ts";

const TEXT = doc(
  p("قالَ مُحَمَّدٌ إنّ الكِتابَ على الطاولة، وأنّ أحمد قرأ كتاب العبر."),
  p("وصلت الرسالة إلى مدرسة الأمل في المدرسه القديمة."),
  p("Zoë left the résumé at the café. The resume was gone by noon."),
);
const WORDS = ["محمد", "كتاب", "مدرسة", "resume"];

export default function Search({ lang, theme }: DemoProps) {
  const [editor, setEditor] = useState<MuharrirEditor>();
  const [word, setWord] = useState("");
  const find = (term: string) => {
    setWord(term);
    editor?.search.setQuery({ term });
  };
  return (
    <>
      <div className="demo-choice">
        <input
          type="search"
          dir="auto"
          value={word}
          onChange={(e) => find(e.target.value)}
          placeholder={lang === "ar" ? "ابحث في النص" : "Find in the text"}
          aria-label={lang === "ar" ? "ابحث في النص" : "Find in the text"}
        />
        {WORDS.map((w) => (
          <button key={w} type="button" aria-pressed={w === word} onClick={() => find(w)}>
            {w}
          </button>
        ))}
      </div>
      <Editor
        preset="blocks"
        frame="none"
        toolbar={false}
        content={TEXT}
        locale={lang}
        theme={theme}
        onReady={setEditor}
      />
    </>
  );
}
