import { LOCALES } from "@muharrir/core";
import { MiniEditor } from "@muharrir/react/profiles";
import type { DemoProps } from "./_content.ts";

export default function Mini({ lang, theme }: DemoProps) {
  return (
    <MiniEditor
      locale={LOCALES[lang]}
      theme={theme}
      placeholder={lang === "ar" ? "ملاحظة قصيرة" : "A short note"}
    />
  );
}
