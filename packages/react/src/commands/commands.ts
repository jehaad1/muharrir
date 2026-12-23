import type { MessageKey, MuharrirEditor } from "@muharrir/core";
import { availableItems, fold, labelOf } from "../blocks/catalog.ts";
import type { EditorUI } from "../context/ui.ts";
import type { IconName } from "../ui/icons.tsx";
import { formatShortcut } from "../ui/shortcut.ts";
import { TOOLBAR_ITEMS, type ToolbarItemId, type ToolbarMenuId } from "../ui/toolbar-items.ts";

/** Where a command is listed in the palette. */
export type CommandGroup = "format" | "insert" | "edit" | "navigate" | "custom";

/** One palette entry. */
export interface CommandItem {
  readonly id: string;
  /** Already localized. */
  readonly label: string;
  readonly group: CommandGroup;
  readonly icon?: IconName;
  /** Extra search terms (any language). */
  readonly keywords?: readonly string[];
  /** Formatted shortcut hint. */
  readonly shortcut?: string;
  /** Toggle state for format commands (shown as "on"). */
  readonly pressed?: boolean;
  run(editor: MuharrirEditor): void;
}

/** What the palette needs from the surrounding UI. */
export interface CommandContext {
  readonly openFind: () => void;
  readonly openLink: () => void;
  /** What the host changed in the `/` menu: the palette offers the same blocks. */
  readonly slash?: EditorUI["slash"] | undefined;
  /** Extra commands from the host or other packages (AI, database, …). */
  readonly extra?: readonly CommandItem[];
}

const FORMAT: readonly Exclude<ToolbarItemId, ToolbarMenuId>[] = [
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "highlight",
  "subscript",
  "superscript",
  "link",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "codeBlock",
  "divider",
  "comment",
];

/** Headings of the document as navigation targets (cheap: one block listing, only when the palette opens). */
function headings(
  editor: MuharrirEditor,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): CommandItem[] {
  return editor.blocks
    .list({ type: "heading" })
    .filter((b) => b.text.trim() !== "")
    .map((b) => ({
      id: `go:${b.id}`,
      label: t("palette.goTo", { title: b.text.trim().slice(0, 80) }),
      group: "navigate" as const,
      keywords: [b.text],
      run: (e: MuharrirEditor) => {
        e.focus();
        e.selection.set(b.pos + 1);
        const dom = e.tiptap.view.nodeDOM(b.pos);
        if (dom instanceof Element) dom.scrollIntoView({ block: "center" });
      },
    }));
}

/** Build the palette's commands for the editor's current state (formatting reflects the selection). */
export function buildCommands(editor: MuharrirEditor, ctx: CommandContext): readonly CommandItem[] {
  const t = (key: MessageKey, params?: Record<string, string | number>): string =>
    editor.t.t(key, params);
  const state = editor.activeState();
  const editable = editor.isEditable;
  const out: CommandItem[] = [];
  if (editable) {
    for (const id of FORMAT) {
      const spec = TOOLBAR_ITEMS[id];
      if (!editor.features.has(spec.feature)) continue;
      if (spec.can && !spec.can(editor, state)) continue;
      out.push({
        id: `format:${id}`,
        label: t(spec.label),
        group: "format",
        icon: spec.icon,
        keywords: [id],
        ...(spec.shortcut ? { shortcut: formatShortcut(spec.shortcut) } : {}),
        ...(spec.pressed ? { pressed: spec.pressed(state) } : {}),
        run: (e) => void spec.run(e, { openLink: ctx.openLink }),
      });
    }
    for (const item of availableItems(editor, ctx.slash)) {
      out.push({
        id: `insert:${item.id}`,
        label: labelOf(editor, item),
        group: "insert",
        icon: item.icon,
        keywords: item.keywords,
        run: (e) => void item.run(e),
      });
    }
    out.push(
      {
        id: "edit:undo",
        label: t("history.undo"),
        group: "edit",
        icon: "undo",
        keywords: ["undo"],
        shortcut: formatShortcut("Mod-z"),
        run: (e) => void e.commands.undo(),
      },
      {
        id: "edit:redo",
        label: t("history.redo"),
        group: "edit",
        icon: "redo",
        keywords: ["redo"],
        shortcut: formatShortcut("Mod-y"),
        run: (e) => void e.commands.redo(),
      },
    );
  }
  if (editor.search.available)
    out.push({
      id: "edit:find",
      label: t("palette.find"),
      group: "edit",
      icon: "search",
      keywords: ["find", "replace", "search"],
      shortcut: formatShortcut("Mod-f"),
      run: () => ctx.openFind(),
    });
  out.push(...headings(editor, t));
  out.push(...(ctx.extra ?? []));
  return out;
}

/** Rank commands for a query: label prefix, keyword prefix, then substring (locale-folded); stable otherwise. */
export function filterCommands(
  items: readonly CommandItem[],
  query: string,
): readonly CommandItem[] {
  const q = fold(query.trim());
  if (q === "") return items;
  const ranked: { item: CommandItem; rank: number; order: number }[] = [];
  items.forEach((item, order) => {
    const label = fold(item.label);
    const words = (item.keywords ?? []).map(fold);
    let rank = -1;
    if (label.startsWith(q)) rank = 0;
    else if (words.some((w) => w.startsWith(q))) rank = 1;
    else if (label.includes(q) || words.some((w) => w.includes(q))) rank = 2;
    if (rank >= 0) ranked.push({ item, rank, order });
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).map((r) => r.item);
}
