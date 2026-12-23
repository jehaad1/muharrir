import { Editor } from "@muharrir/react";
import { type CSSProperties, useState } from "react";
import { type DemoProps, LETTER } from "./_content.ts";

const INKS = { blue: "#1d49d6", red: "#dc3319", green: "#0b7a55", violet: "#7c3aed" };
const NAMES = {
  blue: ["Blue", "أزرق"],
  red: ["Red", "أحمر"],
  green: ["Green", "أخضر"],
  violet: ["Violet", "بنفسجي"],
};

export default function Styling({ lang, theme }: DemoProps) {
  const [ink, setInk] = useState<keyof typeof INKS>("green");
  const style = {
    "--muharrir-accent": INKS[ink],
    "--muharrir-font-sans": "Georgia, ui-serif, serif",
    "--muharrir-radius-md": "14px",
  } as CSSProperties;
  return (
    <>
      <div className="demo-choice">
        {(Object.keys(INKS) as (keyof typeof INKS)[]).map((name) => (
          <button key={name} type="button" aria-pressed={name === ink} onClick={() => setInk(name)}>
            {NAMES[name][lang === "ar" ? 1 : 0]}
          </button>
        ))}
      </div>
      <Editor
        preset="article"
        frame="none"
        style={style}
        content={LETTER[lang]}
        locale={lang}
        theme={theme}
      />
    </>
  );
}
