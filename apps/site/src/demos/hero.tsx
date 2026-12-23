import { Editor } from "@muharrir/react";
import { type DemoProps, HERO } from "./_content.ts";

export default function Hero({ lang, theme }: DemoProps) {
  return (
    <Editor preset="blocks" frame="none" toolbar content={HERO[lang]} locale={lang} theme={theme} />
  );
}
