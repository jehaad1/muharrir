import type { JSONObject, PresetName } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { useRef, useState } from "react";
import { type DemoProps, LETTER } from "./_content.ts";

const PRESETS: readonly PresetName[] = ["comment", "article", "blocks", "document"];
const NAMES: Record<string, readonly [string, string]> = {
  comment: ["Comment box", "مربع تعليق"],
  article: ["Article", "مقال"],
  blocks: ["Page of blocks", "صفحة كتل"],
  document: ["Document", "مستند"],
};

export default function Presets({ lang, theme }: DemoProps) {
  const [preset, setPreset] = useState<PresetName>("comment");
  const doc = useRef<JSONObject>(LETTER[lang]);
  return (
    <>
      <div className="demo-choice">
        {PRESETS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === preset}
            onClick={() => setPreset(name)}
          >
            {NAMES[name]?.[lang === "ar" ? 1 : 0]}
          </button>
        ))}
      </div>
      <Editor
        key={preset}
        preset={preset}
        frame="none"
        content={doc.current}
        onChange={(change) => {
          doc.current = change.getJSON();
        }}
        locale={lang}
        theme={theme}
      />
    </>
  );
}
