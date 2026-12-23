"use client";

import {
  type EditorMode,
  type JSONObject,
  type MuharrirEditor,
  type PresetName,
  webStorageKeyValue,
} from "@muharrir/core";
import { Content, Editor, type ThemeName, useCreateEditor, useEditorState } from "@muharrir/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { seedDoc } from "../lib/seed";
import { loadDocs, type StoredDoc, saveDocs } from "../lib/storage";
import { Inspector } from "./inspector";
import { Outline } from "./outline";

type View = "edit" | "published";
const PRESETS: readonly PresetName[] = ["blocks", "document", "article"];

const download = (name: string, mime: string, data: string): void => {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

/**
 * A full document workspace on Muharrir: document list (localStorage), outline, inspector, modes, presets, theme,
 * RTL, import/export, autosave and a "published" static view — everything is client state around ONE editor.
 */
export function Workspace(): React.JSX.Element | null {
  const [docs, setDocs] = useState<StoredDoc[] | null>(null);
  const [activeId, setActiveId] = useState("welcome");
  useEffect(() => {
    const loaded = loadDocs();
    setDocs(loaded);
    setActiveId(loaded[0]?.id ?? "welcome");
  }, []);
  if (!docs) return null;
  const active = docs.find((d) => d.id === activeId) ?? docs[0];
  if (!active) return null;
  return (
    <Surface
      key={active.id}
      docs={docs}
      active={active}
      onSelect={setActiveId}
      onDocs={(next) => {
        setDocs(next);
        saveDocs(next);
      }}
    />
  );
}

interface SurfaceProps {
  readonly docs: StoredDoc[];
  readonly active: StoredDoc;
  readonly onSelect: (id: string) => void;
  readonly onDocs: (docs: StoredDoc[]) => void;
}

function Surface({ docs, active, onSelect, onDocs }: SurfaceProps): React.JSX.Element {
  const [theme, setTheme] = useState<ThemeName>("light");
  const [locale, setLocale] = useState("en");
  const [preset, setPreset] = useState<PresetName>("blocks");
  const [mode, setMode] = useState<EditorMode>("edit");
  const [view, setView] = useState<View>("edit");
  const [panel, setPanel] = useState(true);
  const latest = useRef<JSONObject>(active.json);
  const docsRef = useRef(docs);
  docsRef.current = docs;

  const persist = useCallback(
    (json: JSONObject, title?: string): void => {
      latest.current = json;
      onDocs(
        docsRef.current.map((d) =>
          d.id === active.id ? { ...d, json, title: title ?? d.title, updatedAt: Date.now() } : d,
        ),
      );
    },
    [active.id, onDocs],
  );

  // The editor is re-created only when the preset or language changes (content is carried over via `latest`).
  const editor = useCreateEditor(
    {
      preset,
      locale,
      content: latest.current,
      // Crash safety: unsaved edits are snapshotted and offered back after a reload (RecoveryBanner).
      journal: { store: webStorageKeyValue(window.localStorage), docId: active.id },
      onChange: (change) => persist(change.getJSON()),
    },
    [active.id, preset, locale],
  );
  useEffect(() => {
    editor.setMode(mode);
  }, [editor, mode]);

  const rtl = locale === "ar";
  const words = useEditorState(
    editor,
    (e) => e.getText().trim().split(/\s+/).filter(Boolean).length,
  );

  const importFile = async (file: File): Promise<void> => {
    const text = await file.text();
    const type = file.name.endsWith(".json")
      ? "json"
      : file.name.endsWith(".md")
        ? "markdown"
        : "html";
    const result = editor.setContent(type === "json" ? (JSON.parse(text) as JSONObject) : text, {
      contentType: type,
    });
    if (!result.ok) window.alert(`Import failed: ${result.error.message}`);
  };

  return (
    <div
      className="ws muharrir-root"
      data-ws-theme={theme === "dark" ? "dark" : "light"}
      data-muharrir-theme={theme === "system" ? undefined : theme}
      data-panel={panel ? "open" : "closed"}
      dir={rtl ? "rtl" : "ltr"}
      style={{ colorScheme: theme === "system" ? undefined : theme }}
    >
      <header className="ws-top">
        <input
          className="ws-title"
          aria-label="Document title"
          value={active.title}
          onChange={(e) => persist(latest.current, e.target.value)}
        />
        <span className="ws-status" role="status">
          Saved {new Date(active.updatedAt).toLocaleTimeString()} · {words} words
        </span>
        <label>
          Mode{" "}
          <select
            aria-label="Mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as EditorMode)}
          >
            <option value="edit">Edit</option>
            <option value="readOnly">Read-only</option>
            <option value="locked">Locked</option>
          </select>
        </label>
        <label>
          Preset{" "}
          <select
            aria-label="Preset"
            value={preset}
            onChange={(e) => setPreset(e.target.value as PresetName)}
          >
            {PRESETS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          Language{" "}
          <select aria-label="Language" value={locale} onChange={(e) => setLocale(e.target.value)}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
        <label>
          Theme{" "}
          <select
            aria-label="Theme"
            value={theme}
            onChange={(e) => setTheme(e.target.value as ThemeName)}
          >
            <option>light</option>
            <option>dark</option>
            <option>system</option>
          </select>
        </label>
        <button
          type="button"
          aria-pressed={view === "published"}
          onClick={() => setView(view === "edit" ? "published" : "edit")}
        >
          Published view
        </button>
        <ExportMenu editor={editor} title={active.title} onImport={importFile} />
        <button type="button" aria-pressed={panel} onClick={() => setPanel(!panel)}>
          Inspector
        </button>
      </header>

      <nav className="ws-side" aria-label="Documents">
        <h3>Documents</h3>
        <ul>
          {docs.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className="ws-doc"
                aria-current={d.id === active.id}
                onClick={() => onSelect(d.id)}
              >
                {d.title || "Untitled"}
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            const id = `doc-${Date.now().toString(36)}`;
            onDocs([
              ...docs,
              {
                id,
                title: "Untitled",
                json: { type: "doc", content: [{ type: "paragraph" }] },
                updatedAt: Date.now(),
              },
            ]);
            onSelect(id);
          }}
        >
          + New document
        </button>
        <button
          type="button"
          disabled={docs.length < 2}
          onClick={() => {
            const rest = docs.filter((d) => d.id !== active.id);
            onDocs(rest);
            onSelect(rest[0]?.id ?? "welcome");
          }}
        >
          Delete
        </button>
        <button type="button" onClick={() => persist(seedDoc())}>
          Reset to sample
        </button>
        <h3>Outline</h3>
        <Outline editor={editor} />
      </nav>

      <main className="ws-main" data-view={view}>
        {view === "edit" ? (
          <Editor
            key={`${active.id}-${preset}-${locale}`}
            editor={editor}
            theme={theme}
            statusBar
            width="wide"
          />
        ) : (
          <Content content={latest.current} theme={theme} dir={rtl ? "rtl" : "ltr"} />
        )}
      </main>

      {panel ? (
        <aside className="ws-inspector" aria-label="Inspector">
          <Inspector editor={editor} />
        </aside>
      ) : null}
    </div>
  );
}

function ExportMenu({
  editor,
  title,
  onImport,
}: {
  editor: MuharrirEditor;
  title: string;
  onImport: (file: File) => Promise<void>;
}): React.JSX.Element {
  const slug = (title || "document").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return (
    <>
      <button type="button" onClick={() => void editor.clipboard.copyAs("markdown")}>
        Copy Markdown
      </button>
      <button
        type="button"
        onClick={() => download(`${slug}.md`, "text/markdown", editor.getMarkdown().output)}
      >
        .md
      </button>
      <button type="button" onClick={() => download(`${slug}.html`, "text/html", editor.getHTML())}>
        .html
      </button>
      <button
        type="button"
        onClick={() =>
          download(`${slug}.json`, "application/json", JSON.stringify(editor.getJSON(), null, 2))
        }
      >
        .json
      </button>
      <label>
        <span className="ws-status">Import </span>
        <input
          type="file"
          accept=".md,.html,.json"
          aria-label="Import file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onImport(file);
            e.target.value = "";
          }}
        />
      </label>
    </>
  );
}
