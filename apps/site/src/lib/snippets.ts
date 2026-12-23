/** The code shown on the first page. */
export const SNIPPETS: Readonly<Record<string, readonly [lang: string, code: string]>> = {
  start: [
    "tsx",
    `import "@muharrir/styles/muharrir.css";
import { Editor } from "@muharrir/react";

export function Page({ doc, save }) {
  return (
    <Editor
      content={doc}
      onChange={(change) => save(change.getJSON())}
    />
  );
}`,
  ],
  feature: [
    "tsx",
    `<Editor
  preset="blocks"
  locale="ar"
  features={{ video: false, table: { colors: false } }}
  style={{ "--muharrir-accent": "#1d49d6" }}
/>`,
  ],
};
