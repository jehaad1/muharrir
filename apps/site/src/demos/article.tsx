import { Editor } from "@muharrir/react";
import { ARTICLE, type DemoProps } from "./_content.ts";

export default function Article({ lang, theme }: DemoProps) {
  return (
    <Editor preset="article" frame="none" content={ARTICLE[lang]} locale={lang} theme={theme} />
  );
}
