import { Editor } from "@muharrir/react";
import { type DemoProps, PRICES } from "./_content.ts";

export default function Tables({ lang, theme }: DemoProps) {
  return <Editor preset="blocks" frame="none" content={PRICES[lang]} locale={lang} theme={theme} />;
}
