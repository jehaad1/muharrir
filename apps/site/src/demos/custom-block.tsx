import { defineNestedEditorBlock } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { type DemoProps, doc, p } from "./_content.ts";

const recipe = defineNestedEditorBlock({
  id: "recipe",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
  label: "Recipe",
});

export default function CustomBlock({ lang, theme }: DemoProps) {
  const ar = lang === "ar";
  const inside = doc(
    p(ar ? "كوبان من الأرز، وليمونة سوداء." : "Two cups of rice, one dried lime."),
  );
  const content = doc(
    p(
      ar
        ? "البطاقة التالية كتلة خاصة، وفي داخلها محرّر."
        : "The card below is a block of our own, with an editor inside.",
    ),
    { type: "recipe", attrs: { doc: inside, label: ar ? "كبسة" : "Kabsa" } },
    p(),
  );
  return (
    <Editor
      preset="blocks"
      frame="none"
      extend={[recipe]}
      content={content}
      locale={lang}
      theme={theme}
    />
  );
}
