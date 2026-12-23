import { createMemoryCommentStore } from "@muharrir/core";
import { CommentsPanel, Editor } from "@muharrir/react";
import { useMemo } from "react";
import { type DemoProps, doc, LETTER, p } from "./_content.ts";

export default function Comments({ lang, theme }: DemoProps) {
  const me = useMemo(() => ({ id: "sarah", name: lang === "ar" ? "سارة" : "Sarah" }), [lang]);
  const store = useMemo(() => createMemoryCommentStore({ user: me }), [me]);
  return (
    <Editor
      preset="blocks"
      frame="none"
      user={me}
      comments={store}
      content={LETTER[lang]}
      locale={lang}
      theme={theme}
      onReady={(editor) => {
        const first = editor.blocks.list().find((b) => b.type === "paragraph");
        const note = doc(p(lang === "ar" ? "ابدأ من السفينة؟" : "Start on the ship instead?"));
        if (first) void editor.comments.create(note, { blockId: first.id });
      }}
    >
      <CommentsPanel users={(id) => (id === me.id ? me : undefined)} />
    </Editor>
  );
}
