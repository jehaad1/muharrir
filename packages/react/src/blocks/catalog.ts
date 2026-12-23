import type { MuharrirEditor } from "@muharrir/core";
import type { ReactNode } from "react";
import type { EditorUI } from "../context/ui.ts";
import type { IconName } from "../ui/icons.tsx";
import { ACCEPT, pickFiles } from "./pick-files.ts";

/** One insertable / convertible block (slash menu and "turn into"). */
export interface BlockItem {
  readonly id: string;
  /** Feature that must be enabled. */
  readonly feature: string;
  /** Translation key of the label (`block.*`). */
  readonly label: Parameters<MuharrirEditor["t"]["t"]>[0];
  readonly labelParams?: Readonly<Record<string, string | number>>;
  readonly icon: IconName;
  /** A name that is already in the reader's language, instead of `label` (rows a host adds). */
  readonly title?: string;
  /** A drawing instead of `icon` (rows a host adds). */
  readonly glyph?: ReactNode;
  /** Extra search terms (English); the localized label is always searched too. */
  readonly keywords: readonly string[];
  /** Keyboard hint shown in the menu. */
  readonly hint?: string;
  /** The heading it stands under while nothing is typed (default: by what it is, else the page's own things). */
  readonly group?: BlockGroup;
  /** Extra availability check (media items need an uploader). */
  available?(editor: MuharrirEditor): boolean;
  /** Convert/insert at the caret (the typed `/query` is already removed). */
  run(editor: MuharrirEditor): boolean;
}

/** A slash item that opens the file picker for one media kind (the upload pipeline inserts the placeholders). */
const media = (kind: "image" | "video" | "audio" | "file", icon: IconName): BlockItem => ({
  id: kind,
  feature: kind,
  label: `media.${kind}`,
  icon,
  keywords: [
    kind,
    "upload",
    "attach",
    ...(kind === "file" ? ["document", "pdf"] : [kind === "image" ? "picture" : "media"]),
  ],
  available: (e) => e.uploads.enabled,
  run: (e) => {
    pickFiles(ACCEPT[kind], true, (files) => void e.uploads.insertFiles(files));
    return true;
  },
});

const heading = (level: 1 | 2 | 3): BlockItem => ({
  id: `heading${level}`,
  feature: "heading",
  label: "block.heading",
  labelParams: { level },
  // One glyph per level: three identical "H" rows read as one choice offered three times.
  icon: level === 1 ? "heading" : level === 2 ? "heading-2" : "heading-3",
  keywords: ["heading", "title", "h", `h${level}`, "header"],
  hint: "#".repeat(level),
  run: (e) => e.commands.setHeading({ level }),
});

type DatabaseKind = "table" | "board" | "calendar" | "gallery" | "timeline" | "chart";
const DATABASE_KINDS: readonly {
  readonly kind: DatabaseKind;
  readonly label: BlockItem["label"];
  readonly icon: IconName;
  readonly keywords: readonly string[];
}[] = [
  {
    kind: "table",
    label: "block.database",
    icon: "database",
    keywords: ["database", "table", "db", "spreadsheet", "data"],
  },
  {
    kind: "board",
    label: "block.databaseBoard",
    icon: "board",
    keywords: ["board", "kanban", "database", "status", "columns"],
  },
  {
    kind: "calendar",
    label: "block.databaseCalendar",
    icon: "calendar",
    keywords: ["calendar", "database", "dates", "schedule", "month"],
  },
  {
    kind: "gallery",
    label: "block.databaseGallery",
    icon: "gallery",
    keywords: ["gallery", "database", "cards", "grid"],
  },
  {
    kind: "timeline",
    label: "block.databaseTimeline",
    icon: "timeline",
    keywords: ["timeline", "gantt", "database", "roadmap"],
  },
  {
    kind: "chart",
    label: "block.databaseChart",
    icon: "chart",
    keywords: ["chart", "graph", "database", "bar", "pie", "analytics"],
  },
];

/**
 * Slash items that create a database through the host's adapter (`editor.databases.provider`, installed by
 * `<DatabaseBlocks>`), then insert the reference block. Hidden when no provider is installed.
 */
function databaseItems(): readonly BlockItem[] {
  return DATABASE_KINDS.map((d) => ({
    id: d.kind === "table" ? "database" : `database-${d.kind}`,
    feature: "database",
    label: d.label,
    icon: d.icon,
    keywords: d.keywords,
    available: (e) => e.databases.provider !== null,
    run: (e) => {
      const provider = e.databases.provider;
      if (!provider) return false;
      void provider
        .create({ template: "tasks", view: d.kind })
        .then((made) =>
          e.commands.insertBlock("database", {
            databaseId: made.databaseId,
            viewId: made.viewId ?? null,
          }),
        )
        .catch(() => undefined);
      return true;
    },
  }));
}

/** The kinds of blocks the slash menu shows under a heading of their own while nothing is typed. */
export type BlockGroup = "text" | "lists" | "media" | "page" | "data";

// module-state-ok: immutable lookup tables, never mutated
const GROUPS: readonly BlockGroup[] = ["text", "lists", "media", "page", "data"];
const GROUP_OF: Readonly<Record<string, BlockGroup>> = {
  paragraph: "text",
  heading1: "text",
  heading2: "text",
  heading3: "text",
  blockquote: "text",
  callout: "text",
  codeBlock: "text",
  bulletList: "lists",
  orderedList: "lists",
  taskList: "lists",
  toggle: "lists",
  image: "media",
  video: "media",
  audio: "media",
  file: "media",
  embed: "media",
  bookmark: "media",
  table: "page",
  columns: "page",
  divider: "page",
  toc: "page",
  mathBlock: "page",
};
/** The built-in items in the order of the table above (the daily ones first), then the others as they come. */
const ORDER = Object.keys(GROUP_OF);
const place = (item: BlockItem): number => {
  const at = ORDER.indexOf(item.id);
  return at < 0 ? ORDER.length : at;
};

/** The group of an item: its own (`item.group`), or the built-in one (everything else belongs to the page). */
const groupOf = (item: BlockItem): BlockGroup =>
  item.group ?? GROUP_OF[item.id] ?? (item.feature === "database" ? "data" : "page");

/**
 * The items under their groups, daily ones first; empty groups are left out. `order` names the groups to put first.
 *
 * @since 1.0.0
 */
export function groupItems(
  items: readonly BlockItem[],
  order: readonly BlockGroup[] = [],
): readonly { readonly group: BlockGroup; readonly items: readonly BlockItem[] }[] {
  const sorted = [...items].sort((a, b) => place(a) - place(b));
  return [...new Set([...order, ...GROUPS])]
    .map((group) => ({
      group,
      items: sorted.filter((i) => groupOf(i) === group),
    }))
    .filter((g) => g.items.length > 0);
}

/** All block items, in menu order. */
export const BLOCK_ITEMS: readonly BlockItem[] = [
  {
    id: "paragraph",
    feature: "paragraph",
    label: "block.paragraph",
    icon: "paragraph",
    keywords: ["text", "paragraph", "plain", "p"],
    run: (e) => e.commands.setParagraph(),
  },
  heading(1),
  heading(2),
  heading(3),
  {
    id: "bulletList",
    feature: "bulletList",
    label: "block.bulletList",
    icon: "list-bullet",
    keywords: ["bullet", "list", "ul", "unordered"],
    hint: "-",
    run: (e) => e.commands.toggleBulletList(),
  },
  {
    id: "orderedList",
    feature: "orderedList",
    label: "block.orderedList",
    icon: "list-ordered",
    keywords: ["numbered", "ordered", "list", "ol", "1."],
    hint: "1.",
    run: (e) => e.commands.toggleOrderedList(),
  },
  {
    id: "taskList",
    feature: "taskList",
    label: "block.taskList",
    icon: "list-check",
    keywords: ["todo", "to-do", "task", "check", "checklist", "[]"],
    hint: "[]",
    run: (e) => e.commands.toggleTaskList(),
  },
  {
    id: "toggle",
    feature: "toggle",
    label: "block.toggle",
    icon: "toggle",
    keywords: ["toggle", "collapse", "expand", "details", "accordion"],
    run: (e) => e.commands.insertToggle(),
  },
  {
    id: "blockquote",
    feature: "blockquote",
    label: "block.blockquote",
    icon: "quote",
    keywords: ["quote", "blockquote", "citation"],
    hint: ">",
    run: (e) => e.commands.toggleBlockquote(),
  },
  {
    id: "callout",
    feature: "callout",
    label: "block.callout",
    icon: "callout",
    keywords: ["callout", "note", "info", "warning", "tip", "alert", "admonition"],
    run: (e) => e.commands.insertBlock("callout"),
  },
  {
    id: "codeBlock",
    feature: "codeBlock",
    label: "block.codeBlock",
    icon: "code-block",
    keywords: ["code", "snippet", "pre", "```"],
    hint: "```",
    run: (e) => e.commands.toggleCodeBlock(),
  },
  {
    id: "divider",
    feature: "divider",
    label: "block.divider",
    icon: "divider",
    keywords: ["divider", "separator", "rule", "hr", "line", "---"],
    hint: "---",
    run: (e) => e.commands.insertBlock("divider"),
  },
  {
    id: "columns",
    feature: "columns",
    label: "block.columns",
    icon: "columns",
    keywords: ["columns", "layout", "side by side", "grid"],
    run: (e) => e.commands.insertBlock("columns"),
  },
  {
    id: "mathBlock",
    feature: "math",
    label: "block.mathBlock",
    icon: "math",
    keywords: ["math", "equation", "latex", "formula", "katex"],
    hint: "$$",
    run: (e) => e.commands.insertBlock("mathBlock"),
  },
  {
    id: "toc",
    feature: "toc",
    label: "block.toc",
    icon: "toc",
    keywords: ["toc", "contents", "outline", "table of contents"],
    run: (e) => e.commands.insertBlock("toc"),
  },
  {
    id: "table",
    feature: "table",
    label: "block.table",
    icon: "table",
    keywords: ["table", "grid", "spreadsheet", "rows", "columns"],
    run: (e) => e.commands.insertTable(),
  },
  {
    id: "embed",
    feature: "embed",
    label: "block.embed",
    icon: "video",
    keywords: ["embed", "youtube", "vimeo", "figma", "spotify", "loom", "iframe"],
    run: (e) => {
      e.embeds.prompt("embed");
      return true;
    },
  },
  {
    id: "bookmark",
    feature: "bookmark",
    label: "block.bookmark",
    icon: "link",
    keywords: ["bookmark", "link", "card", "preview", "url"],
    run: (e) => {
      e.embeds.prompt("bookmark");
      return true;
    },
  },
  {
    id: "noteLink",
    feature: "noteLink",
    label: "block.noteLink",
    icon: "link",
    keywords: ["link", "note", "page", "wiki", "backlink", "reference"],
    hint: "[[",
    run: (e) => e.commands.startNoteLink(),
  },
  media("image", "image"),
  media("video", "video"),
  media("audio", "audio"),
  media("file", "file"),
  {
    id: "island",
    feature: "island",
    label: "block.island",
    icon: "copy",
    keywords: ["embed", "nested", "island", "note", "editor", "card"],
    run: (e) => e.commands.insertBlock("island"),
  },
  ...databaseItems(),
  {
    id: "pageBreak",
    feature: "pageBreak",
    label: "block.pageBreak",
    icon: "page-break",
    keywords: ["page", "break", "print", "pagebreak"],
    run: (e) => e.commands.insertBlock("pageBreak"),
  },
];

/**
 * Blocks that are pages of their own (a table, columns, a toggle, an embed...): offered in the body, never inside a
 * table cell, where inserting one split the table around it. Text, headings, lists, quotes, code, equations and dividers
 * stay available in cells.
 */
// module-state-ok: immutable constant
const NOT_IN_CELLS: ReadonlySet<string> = new Set([
  "toggle",
  "callout",
  "columns",
  "toc",
  "table",
  "embed",
  "bookmark",
  "island",
  "pageBreak",
]);

/** Whether the caret is inside a table cell. */
const inCell = (editor: MuharrirEditor): boolean => {
  if (!editor.isMounted) return false;
  const { $from } = editor.tiptap.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === "tableCell" || name === "tableHeader") return true;
  }
  return false;
};

/** Items available in this editor, where the caret is now. */
export function availableItems(
  editor: MuharrirEditor,
  slash: EditorUI["slash"] = {},
): readonly BlockItem[] {
  const cell = inCell(editor);
  const own = (slash.add ?? []).map(
    (item): BlockItem => ({
      keywords: [],
      icon: "plus",
      feature: "paragraph",
      label: "block.paragraph",
      ...item,
    }),
  );
  return [...BLOCK_ITEMS.filter((item) => !slash.remove?.includes(item.id)), ...own].filter(
    (item) =>
      editor.features.has(item.feature) &&
      (item.available?.(editor) ?? true) &&
      !(cell && NOT_IN_CELLS.has(item.id)),
  );
}

/** The label of an item in the editor's language. */
export function labelOf(editor: MuharrirEditor, item: BlockItem): string {
  return item.title ?? editor.t.t(item.label, item.labelParams);
}

/**
 * Arabic names people type for a block whatever the editor's language, so an Arabic query works in an English editor
 * (an Arabic editor already matches its own labels). Matching is the same as for the English keywords.
 */
// module-state-ok: immutable lookup, never mutated
const ARABIC_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  paragraph: ["نص", "فقرة", "عادي"],
  heading1: ["عنوان", "عنوان 1", "عنوان كبير"],
  heading2: ["عنوان", "عنوان 2"],
  heading3: ["عنوان", "عنوان 3"],
  bulletList: ["قائمة", "نقطية", "نقاط"],
  orderedList: ["قائمة", "مرقمة", "ترقيم"],
  taskList: ["مهام", "مهمة", "قائمة مهام", "تحقق"],
  toggle: ["قابل للطي", "طي", "تفاصيل"],
  blockquote: ["اقتباس"],
  callout: ["تنبيه", "ملاحظة", "معلومة"],
  codeBlock: ["كود", "شيفرة", "برمجة"],
  divider: ["فاصل", "خط"],
  columns: ["أعمدة", "اعمدة"],
  mathBlock: ["معادلة", "رياضيات", "صيغة"],
  toc: ["فهرس", "محتويات", "جدول المحتويات"],
  table: ["جدول", "صفوف", "أعمدة"],
  embed: ["تضمين", "فيديو", "يوتيوب"],
  bookmark: ["رابط", "إشارة", "بطاقة"],
  noteLink: ["رابط", "ملاحظة", "صفحة"],
  island: ["محرر", "بطاقة"],
  pageBreak: ["صفحة", "فاصل صفحة", "طباعة"],
  image: ["صورة"],
  video: ["فيديو"],
  audio: ["صوت", "تسجيل"],
  file: ["ملف", "مرفق"],
  database: ["جدول", "قاعدة بيانات", "بيانات"],
};

/**
 * Rank items for a typed query: exact label > exact keyword > label prefix > start of a later word or of a keyword >
 * inside the label (three letters and more); within a rank the shorter name first, then the menu's order.
 * Matching is case-insensitive and diacritic-insensitive (so Arabic harakat do not block a match).
 */
export function filterItems(
  editor: MuharrirEditor,
  items: readonly BlockItem[],
  query: string,
): readonly BlockItem[] {
  const q = fold(query.trim());
  if (q === "") return items;
  const ranked: { item: BlockItem; rank: number; order: number }[] = [];
  items.forEach((item, order) => {
    const label = fold(labelOf(editor, item));
    const words = [...item.keywords, ...(ARABIC_KEYWORDS[item.id] ?? [])].map(fold);
    let rank = -1;
    // The exact name wins over a longer name that merely starts with it ("/table" is Table, not Table of contents), and
    // an exact keyword does the same in another language (an Arabic editor typing "/table" gets the table, whose Arabic
    // name does not start with the English word, before Table of contents, whose keyword merely starts with it).
    if (label === q) rank = -3;
    else if (words.some((w) => w === q)) rank = -2;
    else if (label.startsWith(q)) rank = 0;
    else if ([label, ...words].some((w) => ` ${w}`.includes(` ${q}`))) rank = 1;
    // Letters inside a word say little until there are a few ("ta" is not "attach" or "quotation").
    else if (q.length > 2 && label.includes(q)) rank = 2;
    if (rank !== -1) ranked.push({ item, rank, order });
  });
  // Among equal ranks the shorter name first ("/tab" is Table before Table of contents), then the menu's own order.
  const len = new Map(ranked.map((r) => [r.item, labelOf(editor, r.item).length]));
  return ranked
    .sort(
      (a, b) =>
        a.rank - b.rank || (len.get(a.item) ?? 0) - (len.get(b.item) ?? 0) || a.order - b.order,
    )
    .map((r) => r.item);
}

/** Locale-tolerant text for matching: case, Latin accents, Arabic diacritics and tatweel are ignored. */
export const fold = (s: string): string =>
  s
    .normalize("NFKD")
    .replaceAll(/[\p{M}\u0640]/gu, "")
    .toLowerCase();
