import { Editor } from "@muharrir/react";
import { ARTICLE, type DemoProps } from "./_content.ts";

export default function Blocks({ lang, theme }: DemoProps) {
  return (
    <Editor preset="blocks" frame="none" content={ARTICLE[lang]} locale={lang} theme={theme} />
  );
}
