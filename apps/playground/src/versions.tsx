import "@muharrir/styles/muharrir.css";
import { build, createMemoryVersionStore } from "@muharrir/core";
import { EditorContent, EditorProvider, useCreateEditor, VersionHistory } from "@muharrir/react";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

/** An editor next to its version history (`?locale=ar`, `?theme=dark`). */
const params = new URLSearchParams(location.search);
const locale = params.get("locale") ?? "en";
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";

const ar = locale === "ar";
const SEED = build.doc(
  build.h(1, build.text(ar ? "خطة الإطلاق" : "Launch plan")),
  build.p(build.text(ar ? "نُطلق يوم الاثنين." : "We ship on Monday.")),
);

function App(): React.JSX.Element {
  const store = useMemo(() => createMemoryVersionStore(), []);
  const editor = useCreateEditor({ preset: "article", content: SEED, locale }, []);
  return (
    <Page
      title={ar ? "مستند وسجل إصداراته" : "Document with history"}
      dir={editor.dir}
      theme={theme}
      wide
    >
      <EditorProvider editor={editor} theme={theme} className="pg-aside-grid">
        <div className="pg-sheet">
          <EditorContent editor={editor} aria-label="Document" />
        </div>
        <VersionHistory
          store={store}
          authorId="ada"
          users={(id) => (id === "ada" ? { name: "Ada" } : undefined)}
        />
      </EditorProvider>
    </Page>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
