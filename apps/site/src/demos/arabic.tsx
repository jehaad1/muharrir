import { build } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import type { DemoProps } from "./_content.ts";

const { doc, h, p, text } = build;
const LINES = doc(
  h(2, text("سطران، اتجاهان")),
  p(text("كل كتلة تأخذ اتجاهها من نصها، حتى لو بدأ السطر بـ React أو برقم مثل 12.")),
  p(text("Each block takes its direction from its own text, even with محرّر in the middle.")),
  p(text("السعر 1,250 ريالًا (شامل الضريبة) والموعد 14/3.")),
);

export default function Arabic({ lang, theme }: DemoProps) {
  return <Editor preset="blocks" frame="none" content={LINES} locale={lang} theme={theme} />;
}
