# A writing workspace in one file

Autosave, a live outline, AI assistant (scripted demo provider; swap in `openRouter({ endpoint })`), command palette (`Ctrl/⌘+Alt+K`), Arabic/RTL and dark mode switches, Word import and export, all in a single component.

* Source of truth: `apps/playground/src/workspace.tsx` (page `/workspace.html` of the playground). **This document embeds that file verbatim**; `packages/tools/tests/docs-content.test.ts` fails if the two drift apart or the file grows past 150 lines.
* Verified by `tests/e2e/workspace.spec.ts` (`EC-REC-01`): autosave + reload, outline, RTL + dark with axe, `.docx` export and import round trip.
* In your app replace `scriptedProvider` with a real provider behind your proxy (`docs/recipes/openrouter-proxy.md`), `localStorage` with your store, and keep everything else.

```tsx
import "@muharrir/styles/muharrir.css";
import { AIAssistant, AIToolbarButton, scriptedProvider } from "@muharrir/ai";
import { build, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { fromDocx, toDocx } from "@muharrir/export";
import { Button, Editor, Toolbar, useCoarsePointer } from "@muharrir/react";
import { StrictMode, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

/** A writing workspace in one file: autosave, outline, AI, Arabic/RTL, themes, Word import/export. */
const KEY = "workspace:doc";
const SEED: JSONObject = build.doc(
  build.h(1, build.text("Untitled page")),
  build.p(build.text("Start writing. Press / for blocks, Ctrl+Alt+K for commands.")),
);
const load = (): JSONObject => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "") as JSONObject;
  } catch {
    return SEED;
  }
};

type Block = { type?: string; attrs?: { level?: number }; content?: { text?: string }[] };
const outlineOf = (json: JSONObject): { level: number; text: string }[] =>
  ((json["content"] as Block[] | undefined) ?? [])
    .filter((n) => n.type === "heading")
    .map((n) => ({
      level: n.attrs?.level ?? 1,
      text: (n.content ?? []).map((t) => t.text ?? "").join(""),
    }));

function download(name: string, data: string | Uint8Array, type: string): void {
  const blob = new Blob([typeof data === "string" ? data : new Uint8Array(data)], { type });
  Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: name,
  }).click();
}
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function App(): React.JSX.Element {
  const editor = useRef<MuharrirEditor | null>(null);
  const [initial] = useState(load);
  const [outline, setOutline] = useState(() => outlineOf(initial));
  const [saved, setSaved] = useState("Saved");
  const [dark, setDark] = useState(false);
  const [ar, setAr] = useState(false);
  const provider = useMemo(
    () => scriptedProvider([{ text: "A clearer version, in the same voice." }]),
    [],
  );

  const touch = useCoarsePointer(window);
  const importer = useRef<HTMLInputElement>(null);
  const theme = dark ? "dark" : "light";
  const save = (name: string, make: (e: MuharrirEditor) => [string | Uint8Array, string]) => () =>
    editor.current && download(name, ...make(editor.current));

  return (
    <div
      className="muharrir-root workspace"
      data-muharrir-theme={theme}
      dir={ar ? "rtl" : "ltr"}
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignContent: "flex-start",
        gap: 24,
        padding: 16,
        minBlockSize: "100vh",
      }}
    >
      <aside aria-label="Outline" style={{ flex: "1 1 12rem", paddingBlockStart: 8 }}>
        <strong>{ar ? "المحتويات" : "Outline"}</strong>
        <ul style={{ listStyle: "none", padding: 0 }}>
          {outline.map((h, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the outline is a flat, ordered listing
            <li key={i} style={{ paddingInlineStart: (h.level - 1) * 12 }}>
              {h.text}
            </li>
          ))}
        </ul>
        <Button onClick={() => setDark(!dark)}>Theme: {theme}</Button>
        <Button onClick={() => setAr(!ar)}>{ar ? "English" : "العربية"}</Button>
      </aside>
      <main style={{ flex: "999 1 min(100%, 34rem)", minInlineSize: 0 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          <p role="status" aria-label="Autosave" style={{ flex: 1, margin: 8 }}>
            {saved}
          </p>
          <Button onClick={save("page.docx", (e) => [toDocx(e.getJSON()).bytes, DOCX])}>
            Export .docx
          </Button>
          <Button onClick={save("page.md", (e) => [e.getMarkdown().output, "text/markdown"])}>
            Export .md
          </Button>
          <Button onClick={() => importer.current?.click()}>Import .docx</Button>
          <input
            ref={importer}
            hidden
            type="file"
            accept=".docx"
            aria-label="Import .docx"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const { json } = await fromDocx(new Uint8Array(await file.arrayBuffer()));
              editor.current?.setContent(json);
            }}
          />
        </div>
        <Editor
          preset="document"
          content={initial}
          locale={ar ? "ar" : "en"}
          theme={theme}
          statusBar
          toolbar={false}
          slots={{
            header: (
              <AIAssistant provider={provider}>
                <Toolbar {...(touch ? { items: [] } : {})}>
                  <AIToolbarButton />
                </Toolbar>
              </AIAssistant>
            ),
          }}
          onReady={(e) => {
            editor.current = e;
          }}
          onChange={(change) => {
            const json = change.getJSON();
            localStorage.setItem(KEY, JSON.stringify(json));
            setOutline(outlineOf(json));
            setSaved(`Saved ${new Date().toLocaleTimeString("en", { timeStyle: "short" })}`);
          }}
        />
      </main>
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

## What each part does

| Part | What you get |
| --- | --- |
| `<Editor preset="document">` | Both toolbars, the slash menu, block handles, find and replace, the status bar, the command palette and the list of shortcuts |
| `onChange(change)` | Called after a pause. The document is converted only when you call `change.getJSON()` |
| `theme`, `locale` | The same components in dark and in Arabic |
| `<AIAssistant provider>` | Suggestions, changes you see before you keep them, and an agent |
| `toDocx`, `fromDocx` | Word files, from `@muharrir/export`. `result.report` lists what could not be kept |
