import type { BlockId, MuharrirEditor } from "@muharrir/core";
import { useEffect, useMemo } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { blockEdge } from "../geometry/block-edge.ts";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { Icon } from "../ui/icons.tsx";
import { Menu, type MenuEntry } from "../ui/menu.tsx";
import { formatShortcut } from "../ui/shortcut.ts";
import { availableItems, labelOf } from "./catalog.ts";

// module-state-ok: immutable lookup tables, never mutated
const TURN_INTO = new Set([
  "paragraph",
  "heading1",
  "heading2",
  "heading3",
  "bulletList",
  "orderedList",
  "taskList",
  "toggle",
  "blockquote",
  "callout",
  "codeBlock",
]);

import { COLOR_TOKENS as COLORS } from "../ui/color-tokens.ts";

// module-state-ok: immutable
const LISTS = new Set(["bulletList", "orderedList", "taskList"]);

/** Put the caret inside the block so commands act on it. */
function focusBlock(editor: MuharrirEditor, id: string): void {
  const ref = editor.blocks.get(id as never);
  if (ref) editor.selection.set(ref.pos + 1);
}

/** The block under the menu: its type for the "current" check. */
function currentItemId(ref: { type: string; attrs: Readonly<Record<string, unknown>> }): string {
  return ref.type === "heading" ? `heading${String(ref.attrs["level"])}` : ref.type;
}

const swatchCss = (color: string, kind: "text" | "background"): string =>
  color === "default" ? "transparent" : `var(--muharrir-${color}-${kind === "text" ? "fg" : "bg"})`;

/** Apply one menu choice to the block (`kind:value` or a plain action id). */
function runChoice(
  editor: MuharrirEditor,
  id: string,
  choice: string,
  announce: (message: string) => void,
): void {
  const [kind, value] = choice.split(":") as [string, string | undefined];
  const blockId = id as never;
  const sort = (direction: "asc" | "desc"): void => {
    if (editor.blocks.sort(blockId, { direction, locale: editor.locale })) {
      announce(editor.t.t("sort.done", { count: editor.blocks.list({ within: blockId }).length }));
    }
  };
  const move = (command: "moveBlockUp" | "moveBlockDown"): void => {
    editor.blocks.select(blockId);
    editor.commands[command]();
  };
  const actions: Record<string, () => void> = {
    turn: () => {
      focusBlock(editor, id);
      availableItems(editor)
        .find((i) => i.id === value)
        ?.run(editor);
    },
    text: () =>
      void editor.blocks.update(blockId, {
        attrs: { textColor: value === "default" ? null : value },
      }),
    bg: () =>
      void editor.blocks.update(blockId, {
        attrs: { backgroundColor: value === "default" ? null : `${value}-bg` },
      }),
    dir: () =>
      void editor.blocks.update(blockId, { attrs: { dir: value === "auto" ? null : value } }),
    lang: () =>
      void editor.blocks.update(blockId, { attrs: { lang: value === "auto" ? null : value } }),
    duplicate: () => void editor.blocks.duplicate(blockId),
    clearFormatting: () => {
      editor.blocks.select(blockId);
      editor.commands.clearFormatting({ blocks: true });
    },
    copyMarkdown: () => copyBlockAs(editor, blockId, "markdown"),
    copyHtml: () => copyBlockAs(editor, blockId, "html"),
    copyLink: () => {
      if (editor.commands.copyBlockLink(id)) announce(editor.t.t("blockMenu.linkCopied"));
    },
    delete: () => void editor.blocks.remove(blockId),
    lock: () => void editor.blocks.update(blockId, { attrs: { locked: true } }),
    unlock: () => void editor.blocks.update(blockId, { attrs: { locked: null } }),
    moveUp: () => move("moveBlockUp"),
    moveDown: () => move("moveBlockDown"),
    sortAsc: () => sort("asc"),
    sortDesc: () => sort("desc"),
  };
  actions[kind]?.();
}

/** "Copy as …" for one block: select it, then serialize the selection (EC-CPY-03). */
function copyBlockAs(editor: MuharrirEditor, blockId: BlockId, format: "markdown" | "html"): void {
  editor.blocks.select(blockId);
  void editor.clipboard.copyAs(format);
}

/** Languages offered for "language of this part" (any BCP-47 tag can be set through `blocks.update`). */
const LANGUAGES: readonly string[] = ["en", "ar", "fr", "es", "de", "pt", "ru", "zh", "ja", "ko"];

/** A language's own name ("العربية", "Français") so it can be found by someone who reads it. */
function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

const isLine = (entry: MenuEntry | undefined): boolean =>
  entry !== undefined && "kind" in entry && entry.kind === "separator";

/** No line at an edge and never two in a row, once rows were taken away. */
const tidy = (entries: readonly MenuEntry[]): MenuEntry[] =>
  entries.filter(
    (e, i) => !isLine(e) || (i > 0 && i < entries.length - 1 && !isLine(entries[i + 1])),
  );

/** The block menu: turn into, color, duplicate, move, sort, delete; direction, language and copies one level down. */
export function BlockMenu(): React.JSX.Element | null {
  const { editor, dir, blockMenu, closeBlockMenu, announce, ui, classNames } = useEditorContext();
  const own = ui?.blockMenu;
  const t = editor.t;
  const ref = blockMenu ? editor.blocks.get(blockMenu.id as never) : null;
  // Someone else (a collaborator, an agent) may delete the block this menu is about: close it instead of leaving it
  // anchored to a detached element, and give focus back to the text (EC-SYN-06).
  const gone = useEditorState(
    editor,
    (e) => blockMenu !== null && e.blocks.get(blockMenu.id as never) === null,
    Object.is,
  );
  useEffect(() => {
    if (!gone) return;
    closeBlockMenu();
    queueMicrotask(() => {
      if (document.activeElement === document.body) editor.focus();
    });
  }, [gone, closeBlockMenu, editor]);
  const items = useMemo<readonly MenuEntry[]>(() => {
    if (!ref) return [];
    const out: MenuEntry[] = [];
    const current = currentItemId(ref);
    const turn = availableItems(editor).filter((i) => TURN_INTO.has(i.id));
    if (
      ref.type !== "divider" &&
      !ref.type.startsWith("math") &&
      ref.type !== "toc" &&
      ref.type !== "pageBreak"
    ) {
      out.push({
        id: "m-turn",
        label: t.t("blockMenu.turnInto"),
        icon: <Icon name={turn.find((i) => i.id === current)?.icon ?? "paragraph"} />,
        children: turn.map((item) => ({
          id: `turn:${item.id}`,
          label: labelOf(editor, item),
          icon: <Icon name={item.icon} />,
          checked: item.id === current,
        })),
      });
    }
    // "Copy link to block" when the host links notes (the noteLink feature's `blockHref` and `copy`).
    const linkItem = editor.features.has("noteLink")
      ? [
          {
            id: "copyLink",
            label: t.t("blockMenu.copyLink"),
            icon: <Icon name="link" />,
            hint: formatShortcut("Mod-Alt-Shift-l"),
          },
        ]
      : [];
    if (ref.attrs["locked"] === true) {
      // A locked block (EC-MOD-04) refuses edits, moves and deletes: offer only what is still possible.
      return [
        ...linkItem,
        { id: "copyMarkdown", label: t.t("blockMenu.copyMarkdown"), icon: <Icon name="file" /> },
        { id: "copyHtml", label: t.t("blockMenu.copyHtml"), icon: <Icon name="code" /> },
        { kind: "separator", id: "s-lock" },
        { id: "unlock", label: t.t("blockMenu.unlock"), icon: <Icon name="unlock" /> },
      ];
    }
    const siblings = editor.blocks.list(
      ref.parentId ? { within: ref.parentId, depth: ref.depth } : { depth: 0 },
    );
    if ("textColor" in ref.attrs) {
      const text = (ref.attrs["textColor"] as string | null) ?? "default";
      const bg = ((ref.attrs["backgroundColor"] as string | null) ?? "default").replace(/-bg$/, "");
      const row = (kind: "text" | "bg", now: string): MenuEntry => ({
        kind: "swatches",
        id: `g-${kind}`,
        label: t.t(kind === "text" ? "blockMenu.textColor" : "blockMenu.background"),
        swatches: COLORS.map((c) => ({
          id: `${kind}:${c}`,
          label: t.tx(`color.${c}`),
          css: swatchCss(c, kind === "text" ? "text" : "background"),
          checked: c === now,
        })),
      });
      out.push({
        id: "m-color",
        label: t.t("blockMenu.color"),
        icon: <Icon name="palette" />,
        children: [row("text", text), row("bg", bg)],
      });
    }
    // What is done every day stays on the first level; the rest is one level down (docs/internals/behaviors.md §5).
    out.push(
      { kind: "separator", id: "s-turn" },
      {
        id: "duplicate",
        label: t.t("blockMenu.duplicate"),
        icon: <Icon name="copy" />,
        // The chord the behaviors keymap binds (Mod-d), written for this platform (⌘D on a Mac).
        hint: formatShortcut("Mod-d"),
      },
      ...linkItem,
      {
        id: "moveUp",
        label: t.t("blockMenu.moveUp"),
        icon: <Icon name="arrow-up" />,
        disabled: ref.index === 0,
      },
      {
        id: "moveDown",
        label: t.t("blockMenu.moveDown"),
        icon: <Icon name="arrow-down" />,
        disabled: ref.index >= siblings.length - 1,
      },
    );
    if (LISTS.has(ref.type)) {
      out.push(
        { id: "sortAsc", label: t.t("blockMenu.sortAsc"), icon: <Icon name="sort" /> },
        { id: "sortDesc", label: t.t("blockMenu.sortDesc"), icon: <Icon name="sort" /> },
      );
    }
    out.push({ kind: "separator", id: "s-more" });
    if ("dir" in ref.attrs) {
      const dir = (ref.attrs["dir"] as string | null) ?? "auto";
      out.push({
        id: "m-dir",
        label: t.t("blockMenu.direction"),
        icon: <Icon name={editor.dir === "rtl" ? "align-end" : "align-start"} />,
        children: [
          { id: "dir:auto", label: t.t("blockMenu.dirAuto"), checked: dir === "auto" },
          { id: "dir:ltr", label: t.t("blockMenu.dirLtr"), checked: dir === "ltr" },
          { id: "dir:rtl", label: t.t("blockMenu.dirRtl"), checked: dir === "rtl" },
        ],
      });
    }
    if ("lang" in ref.attrs) {
      const lang = (ref.attrs["lang"] as string | null) ?? "auto";
      out.push({
        id: "m-lang",
        label: t.t("blockMenu.language"),
        icon: <Icon name="globe" />,
        children: [
          { id: "lang:auto", label: t.t("blockMenu.langAuto"), checked: lang === "auto" },
          ...LANGUAGES.map((tag) => ({
            id: `lang:${tag}`,
            label: languageName(tag),
            checked: lang.toLowerCase() === tag,
          })),
        ],
      });
    }
    out.push(
      {
        id: "m-copy",
        label: t.t("blockMenu.copyAs"),
        icon: <Icon name="file" />,
        children: [
          { id: "copyMarkdown", label: t.t("blockMenu.copyMarkdown"), icon: <Icon name="file" /> },
          { id: "copyHtml", label: t.t("blockMenu.copyHtml"), icon: <Icon name="code" /> },
        ],
      },
      {
        id: "clearFormatting",
        label: t.t("blockMenu.clearFormatting"),
        icon: <Icon name="clear-format" />,
      },
      { id: "lock", label: t.t("blockMenu.lock"), icon: <Icon name="lock" /> },
      ...(own?.add ?? [])
        .filter((a) => a.when?.(ref.id, editor) ?? true)
        .flatMap((a, i): MenuEntry[] => [
          ...(i === 0 ? [{ kind: "separator" as const, id: "s-own" }] : []),
          {
            id: `own:${a.id}`,
            label: a.label,
            icon: a.glyph ?? <Icon name={a.icon ?? "more"} />,
            ...(a.hint ? { hint: a.hint } : {}),
          },
        ]),
      { kind: "separator", id: "s-del" },
      { id: "delete", label: t.t("blockMenu.delete"), icon: <Icon name="trash" />, hint: "Del" },
    );
    const gone = own?.remove;
    return gone ? tidy(out.filter((e) => !gone.includes(e.id))) : out;
  }, [editor, ref, t, own]);

  const block = blockMenu?.anchor ?? null;
  const anchor = useMemo(() => (block ? blockEdge(block, dir === "rtl", 28) : null), [block, dir]);
  if (!blockMenu || !ref) return null;
  const id = blockMenu.id;
  const select = (choice: string): void => {
    closeBlockMenu();
    if (choice.startsWith("own:"))
      own?.add?.find((a) => `own:${a.id}` === choice)?.run(id as BlockId, editor);
    else runChoice(editor, id, choice, announce);
    editor.focus();
  };
  return (
    <Menu
      open
      anchor={anchor}
      items={items}
      onSelect={select}
      label={t.t("blockMenu.label")}
      {...(classNames?.blockMenu ? { className: classNames.blockMenu } : {})}
      placement="bottom-start"
      offset={4}
      onDismiss={() => {
        closeBlockMenu();
        editor.focus();
      }}
    />
  );
}
