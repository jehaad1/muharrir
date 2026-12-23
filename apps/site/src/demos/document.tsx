import { Editor } from "@muharrir/react";
import { ARTICLE, type DemoProps } from "./_content.ts";

export default function Document({ lang, theme }: DemoProps) {
  return (
    <Editor
      preset="document"
      frame="none"
      statusBar
      content={ARTICLE[lang]}
      locale={lang}
      theme={theme}
    />
  );
}
