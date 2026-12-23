import "@muharrir/styles/muharrir.css";
import "./app.css";
import type { BookmarkResolver, FeaturesConfig, Uploader } from "@muharrir/core";
import {
  type JSONObject,
  LOCALES,
  type MuharrirEditor,
  type PresetName,
  pseudoLocale,
  webStorageKeyValue,
} from "@muharrir/core";
import { Content, Editor, type FontSources, type ThemeName } from "@muharrir/react";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { MATH, renderMath } from "./math.ts";
import { demoNestedStore, nestedBlocks, noteCard, syncedBlock } from "./nested-demo.ts";

const p = (text: string): JSONObject => ({ type: "paragraph", content: [{ type: "text", text }] });
const h = (level: number, text: string): JSONObject => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});
const rich = (parts: ReadonlyArray<string | [string, string]>): JSONObject => ({
  type: "paragraph",
  content: parts.map((x) =>
    typeof x === "string"
      ? { type: "text", text: x }
      : { type: "text", text: x[0], marks: [{ type: x[1] }] },
  ),
});

const node = (type: string, attrs: JSONObject, ...content: JSONObject[]): JSONObject => ({
  type,
  attrs,
  content,
});
const ISLAND: JSONObject = {
  type: "island",
  attrs: {
    preset: "comment",
    label: "Embedded note",
    doc: { type: "doc", content: [p("An editor inside the editor.")] },
  },
};
const ARTICLE: JSONObject = {
  type: "doc",
  content: [
    h(1, "Muharrir, a calm editor"),
    rich([
      "Select some text to see the ",
      ["selection toolbar", "bold"],
      ", press ",
      ["Ctrl+K", "code"],
      " to add a link, type ",
      ["/", "code"],
      " for blocks, and ",
      ["Ctrl+F", "code"],
      " to find.",
    ]),
    { type: "toc" },
    h(2, "Built for every script"),
    p("Text direction follows the content: مرحباً بالعالم، هذا نص عربي يُكتب من اليمين إلى اليسار."),
    node(
      "callout",
      { variant: "tip" },
      p("Drag the handle in the margin to move a block; click it for the block menu."),
    ),
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p("Lossless JSON, HTML and Markdown")] },
        { type: "listItem", content: [p("Accurate positions, even when scaled or scrolled")] },
      ],
    },
    {
      type: "toggle",
      content: [
        { type: "toggleSummary", content: [{ type: "text", text: "A collapsible section" }] },
        { type: "toggleContent", content: [p("Hidden until you open it.")] },
      ],
    },
    { type: "mathBlock", attrs: { latex: "e^{i\\pi} + 1 = 0" } },
    { type: "blockquote", content: [p("Simple things should be simple; hard things possible.")] },
    h(2, "Last section"),
    p("The end."),
  ],
};
/** `?island` adds an embedded editor to the article (kept opt-in: it changes the page layout the other e2e tests measure). */
if (new URLSearchParams(window.location.search).has("island")) {
  const at = (ARTICLE["content"] as JSONObject[]).findIndex((n) => n["type"] === "blockquote");
  (ARTICLE["content"] as JSONObject[]).splice(at, 0, ISLAND);
}
const cell = (text: string, header = false): JSONObject => ({
  type: header ? "tableHeader" : "tableCell",
  content: [p(text)],
});
const tableOf = (rows: readonly (readonly string[])[]): JSONObject => ({
  type: "table",
  content: rows.map((r, i) => ({ type: "tableRow", content: r.map((t) => cell(t, i === 0)) })),
});
/** `?nested` adds custom nested-editor blocks (attr + reference storage) backed by an in-memory store. */
const NESTED = new URLSearchParams(window.location.search).has("nested");
const NESTED_STORE = NESTED ? demoNestedStore() : undefined;
if (NESTED_STORE) window.__nestedDocs = NESTED_STORE.docs;
if (NESTED) {
  const at = (ARTICLE["content"] as JSONObject[]).findIndex((n) => n["type"] === "blockquote");
  (ARTICLE["content"] as JSONObject[]).splice(
    at,
    0,
    ...nestedBlocks({ pick: new URLSearchParams(window.location.search).has("pick") }),
  );
}
/** `?table` adds a table (opt-in for the same reason as `?island`). */
const WITH_TABLE = new URLSearchParams(window.location.search).has("table");
const TABLE_EN = tableOf([
  ["Feature", "Status", "Notes"],
  ["Tables", "Done", "Resize, merge, header row"],
  ["Media", "Next", "Uploads and embeds"],
]);
const TABLE_AR = tableOf([
  ["الميزة", "الحالة", "ملاحظات"],
  ["الجداول", "تم", "تغيير العرض والدمج"],
  ["الوسائط", "التالي", "الرفع والتضمين"],
]);
/** `?grips=off` turns the table grips and "+" handles off (the `table` feature options), for the e2e switch test. */
const PLAIN_TABLE = new URLSearchParams(window.location.search).get("grips") === "off";
/** `?numerals=arab` shows Arabic-Indic digits in ordered-list markers (opt-in: the default page is unchanged). */
const NUMERALS =
  new URLSearchParams(window.location.search).get("numerals") === "arab" ? "arab" : undefined;
if (WITH_TABLE) {
  const at = (ARTICLE["content"] as JSONObject[]).findIndex((n) => n["type"] === "blockquote");
  (ARTICLE["content"] as JSONObject[]).splice(at, 0, TABLE_EN);
}
const ARABIC: JSONObject = {
  type: "doc",
  content: [
    h(1, "مرحباً بكم في محرّر"),
    p("حدّد نصاً لإظهار شريط التنسيق. يعمل المحرر من اليمين إلى اليسار بشكل طبيعي."),
    p("Mixed العربية and English in one line."),
    ...(WITH_TABLE ? [TABLE_AR] : []),
    // `?nested&pick`: the picker fixture also exists in the Arabic document (RTL screenshots).
    ...(NESTED && new URLSearchParams(window.location.search).has("pick")
      ? [
          {
            type: "noteCard",
            attrs: { doc: { type: "doc", content: [p("بطاقة بمحرر خاص بها.")] }, label: "بطاقة" },
          } as JSONObject,
          { type: "syncedBlock", attrs: { docId: null } } as JSONObject,
        ]
      : []),
  ],
};

const PRESETS: readonly PresetName[] = [
  "article",
  "blocks",
  "document",
  "chat",
  "comment",
  "mini",
  "inline",
];

declare global {
  interface Window {
    __muharrir?: Record<string, MuharrirEditor>;
    __nestedDocs?: Map<string, { readonly doc: JSONObject; readonly title?: string | null }>;
  }
}
/** `?journal` turns on the write-ahead journal for the main document (used by the recovery e2e). */
/**
 * `?due`: the due feature on a fixed clock (Saturday 5 Dec 2026, 09:00) and a task whose due chip opens the date
 * popover on a click (the popover tests and shots start here).
 */
const DUE = new URLSearchParams(window.location.search).has("due");
const DUE_CONTENT = {
  type: "doc",
  content: [
    {
      type: "taskList",
      content: [
        {
          type: "taskItem",
          attrs: { checked: false },
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Pay rent " },
                {
                  type: "text",
                  text: "@tomorrow 5:30pm",
                  marks: [{ type: "due", attrs: { date: "2026-12-06T17:30" } }],
                },
                { type: "text", text: " " },
              ],
            },
          ],
        },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: "Notes" }] },
  ],
};
const JOURNAL = new URLSearchParams(window.location.search).has("journal")
  ? {
      store: webStorageKeyValue(window.localStorage, { prefix: "pg:" }),
      docId: "playground",
      intervalMs: 200,
      minSnapshotMs: 200,
    }
  : undefined;
/**
 * `?media` enables a demo uploader that "uploads" to an in-memory blob URL after a short delay (`?media=fail`
 * fails the first attempt of every file, to exercise retry). Real hosts pass a pre-signed R2/S3 uploader.
 */
const MEDIA_MODE = new URLSearchParams(window.location.search).get("media");
const attempts = new Map<string, number>();
const DEMO_UPLOADER: Uploader | undefined =
  MEDIA_MODE !== null
    ? {
        sign: async () => {
          throw new Error("the demo uploader uses a custom transport");
        },
        upload: async ({ file, meta }, progress) => {
          const tries = (attempts.get(meta.key) ?? 0) + 1;
          attempts.set(meta.key, tries);
          for (let i = 1; i <= 4; i++) {
            await new Promise((r) => setTimeout(r, 120));
            progress((meta.size * i) / 4, meta.size);
          }
          if (MEDIA_MODE === "fail" && tries === 1) throw new Error("demo failure");
          return { url: URL.createObjectURL(file) };
        },
        // `?media=signed`: private-bucket stand-in — `https://private.test/x.png` is shown through `/private/x.png?sig=1`.
        ...(MEDIA_MODE === "signed"
          ? {
              resolveUrl: async (src: string) => ({
                url: `${src.replace("https://private.test/", "/private/")}?sig=1`,
                expiresAt: Date.now() + 3_600_000,
              }),
            }
          : {}),
      }
    : undefined;
/**
 * `?fonts` declares a host font for the font menu (`<Editor fonts>`): `brand` is requested from `/fonts/brand.woff2`
 * (the e2e tests serve it) and shows in a serif fallback meanwhile.
 */
const FONTS: FontSources | undefined = new URLSearchParams(window.location.search).has("fonts")
  ? {
      brand: {
        label: "Brand",
        name: "Muharrir Brand",
        src: ["/fonts/brand.woff2"],
        fallback: "Georgia, serif",
        descriptors: { sizeAdjust: "98%" },
      },
    }
  : undefined;
/** The switches of the address change single features. */
const FEATURES: FeaturesConfig = {
  ...(MATH ? { math: { render: renderMath } } : {}),
  ...(DUE ? { due: { now: () => new Date(2026, 11, 5, 9, 0) } } : {}),
  ...(PLAIN_TABLE ? { table: { grips: false, addHandles: false } } : {}),
  ...(FONTS ? { fontFamily: { families: ["sans", "serif", "mono", "brand"] } } : {}),
};
/** `?embed` enables a demo bookmark resolver (a real host fetches Open Graph data server-side). */
const DEMO_BOOKMARKS: BookmarkResolver | undefined = new URLSearchParams(
  window.location.search,
).has("embed")
  ? async (url) => {
      await new Promise((r) => setTimeout(r, 150));
      const host = new URL(url).hostname.replace(/^www\./, "");
      return {
        title: `Demo page on ${host}`,
        description: "A cached preview fetched by the host's resolver.",
        siteName: host,
      };
    }
  : undefined;
/** Demo people/pages for the `@` menu (a real host searches its own directory). */
const PEOPLE = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Linus T", "ليلى أحمد", "عمر خالد"];
const PAGES = ["Roadmap", "Meeting notes", "Design system", "خطة العمل"];
const dir = (names: readonly string[], prefix: string) => ({
  search: async (q: string) =>
    names
      .filter((n) => n.toLowerCase().includes(q.toLowerCase()))
      .map((n) => ({
        id: `${prefix}-${n}`,
        label: n,
        href: `https://example.com/${prefix}/${encodeURIComponent(n)}`,
      })),
});
const DEMO_MENTIONS = { users: dir(PEOPLE, "u"), pages: dir(PAGES, "p") };
const register = (name: string) => (e: MuharrirEditor) => {
  window.__muharrir = { ...window.__muharrir, [name]: e };
};

function App(): React.JSX.Element {
  const [theme, setTheme] = useState<ThemeName>("light");
  const [locale, setLocale] = useState("en");
  const [preset, setPreset] = useState<PresetName>("blocks");
  const rtl = locale === "ar";
  // `en-XA` is the pseudo-locale (accented, 35 % longer): a layout probe for hard-coded or truncated strings.
  const localeProp = useMemo(
    () => (locale === "en-XA" ? pseudoLocale(LOCALES["en"] as never) : locale),
    [locale],
  );
  return (
    <div
      className="muharrir-root pg-shell"
      data-muharrir-theme={theme === "system" ? undefined : theme}
      style={{ colorScheme: theme === "system" ? undefined : theme }}
    >
      <header className="pg-header">
        <h1>Muharrir playground</h1>
        <div className="pg-controls">
          <label>
            Preset
            <select
              aria-label="Preset"
              value={preset}
              onChange={(e) => setPreset(e.target.value as PresetName)}
            >
              {PRESETS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Theme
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
          <label>
            Language
            <select
              aria-label="Language"
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
            >
              <option value="en">English</option>
              <option value="ar">العربية</option>
              <option value="en-XA">Pseudo (en-XA)</option>
            </select>
          </label>
        </div>
      </header>
      <main className="pg-main" dir={rtl ? "rtl" : "ltr"}>
        <section className="pg-section pg-doc" aria-labelledby="doc-h">
          <h2 id="doc-h">Document</h2>
          <p className="pg-note">The same engine, configured by preset.</p>
          <Editor
            key={`${preset}-${locale}`}
            preset={preset}
            locale={localeProp}
            theme={theme}
            content={DUE ? DUE_CONTENT : rtl ? ARABIC : ARTICLE}
            features={FEATURES}
            statusBar
            mentions={DEMO_MENTIONS}
            {...(DEMO_UPLOADER ? { uploader: DEMO_UPLOADER } : {})}
            {...(DEMO_BOOKMARKS ? { bookmarkResolver: DEMO_BOOKMARKS } : {})}
            {...(JOURNAL ? { journal: JOURNAL } : {})}
            {...(NESTED_STORE
              ? { extend: [noteCard, syncedBlock], nestedStore: NESTED_STORE }
              : {})}
            {...(FONTS
              ? {
                  fonts: FONTS,
                }
              : {})}
            {...(NUMERALS ? { numerals: NUMERALS } : {})}
            onReady={register("doc")}
          />
        </section>
        <section className="pg-section" aria-labelledby="chat-h">
          <h2 id="chat-h">Chat composer</h2>
          <p className="pg-note">Mini preset: inline formatting only, no toolbar.</p>
          <Editor
            key={`chat-${locale}`}
            preset="chat"
            locale={locale}
            theme={theme}
            onReady={register("chat")}
          />
        </section>
        <section className="pg-section" aria-labelledby="scaled-h">
          <h2 id="scaled-h">Inside a scaled container</h2>
          <p className="pg-note">
            Overlays are portalled out of transformed ancestors, so they stay exactly on the
            selection.
          </p>
          <div
            className="pg-zoomed"
            style={{ transform: "scale(0.9)", transformOrigin: "top left" }}
          >
            <Editor
              key={`scaled-${locale}`}
              preset="mini"
              locale={locale}
              theme={theme}
              content={{ type: "doc", content: [p("Select me inside a scaled box")] }}
              onReady={register("scaled")}
            />
          </div>
        </section>
        <section className="pg-section" aria-labelledby="static-h">
          <h2 id="static-h">Static content</h2>
          <p className="pg-note">
            No editor mounted: pure render of the same JSON (chat history, previews, SSR).
          </p>
          {/* A second copy of the same document: inert so landmarks (toc) and ids are not announced twice. */}
          <div inert>
            <Content content={rtl ? ARABIC : ARTICLE} theme={theme} dir={rtl ? "rtl" : "ltr"} />
          </div>
        </section>
      </main>
    </div>
  );
}

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
