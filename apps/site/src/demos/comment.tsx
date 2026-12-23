import { LOCALES } from "@muharrir/core";
import { CommentEditor } from "@muharrir/react/profiles";
import type { DemoProps } from "./_content.ts";

export default function Comment({ lang, theme }: DemoProps) {
  return (
    <CommentEditor
      locale={LOCALES[lang]}
      theme={theme}
      placeholder={lang === "ar" ? "اكتب ردًا" : "Write a reply"}
    />
  );
}
