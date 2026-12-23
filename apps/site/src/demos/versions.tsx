import { createMemoryVersionStore } from "@muharrir/core";
import { EditorContent, EditorProvider, useCreateEditor, VersionHistory } from "@muharrir/react";
import { useMemo } from "react";
import { type DemoProps, LETTER } from "./_content.ts";

export default function Versions({ lang, theme }: DemoProps) {
  const ar = lang === "ar";
  const store = useMemo(() => createMemoryVersionStore(), []);
  const editor = useCreateEditor({ preset: "article", content: LETTER[lang], locale: lang }, []);
  return (
    <EditorProvider editor={editor} theme={theme} className="demo-pair">
      <EditorContent editor={editor} aria-label={ar ? "المستند" : "Document"} />
      <VersionHistory
        store={store}
        authorId="sarah"
        users={() => ({ name: ar ? "سارة" : "Sarah" })}
      />
    </EditorProvider>
  );
}
