import { LOCALES } from "@muharrir/core";
import { InlineEditor } from "@muharrir/react/profiles";
import type { DemoProps } from "./_content.ts";

export default function Inline({ lang, theme }: DemoProps) {
  return (
    <InlineEditor
      locale={LOCALES[lang]}
      theme={theme}
      placeholder={lang === "ar" ? "عنوان الصفحة" : "Page title"}
    />
  );
}
