import {
  type CommandProps,
  type EditorState,
  type EditorView,
  KernelNodeBuilder,
  mergeAttributes,
  NodeSelection,
  Plugin,
  PluginKey,
  type ProseNode,
  runCommand,
  type Transaction,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { openTriggerMeta } from "../behaviors/triggers.ts";

/** Attributes of a `noteLink` chip: the note it points to, optionally one block in it, and the title last seen. */
export interface NoteLinkAttrs {
  readonly noteId: string;
  /** A block of the target note (`[[Note#block]]`), or `null` for the note itself. */
  readonly blockId: string | null;
  /** The target's title when the link was made or last refreshed (renames follow through `refreshNoteTitles`). */
  readonly title: string;
}

/** Where a note link or a block link points. */
export interface NoteTarget {
  readonly noteId: string;
  readonly blockId: string | null;
}

/** Options of the note link feature. */
export interface NoteLinkOptions {
  /** Opens a link (a click, or Enter on a selected chip); `newTab` for Ctrl/Cmd-click or middle click. */
  readonly open: ((target: NoteTarget & { readonly newTab: boolean }) => void) | null;
  /** The address a link is written with (copy, export, read-only pages); `null` renders a chip without an address. */
  readonly href: ((target: NoteTarget) => string | null) | null;
  /** The address of a block of THIS document ("Copy link to block"); `null` turns block links off. */
  readonly blockHref: ((blockId: string) => string | null) | null;
  /** Writes a block's address to the clipboard and tells the person (the host owns the clipboard and the toast). */
  readonly copy: ((href: string, info: { readonly blockId: string }) => void) | null;
}

type A = Readonly<Record<string, unknown>>;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const sanitizeNoteLink = (a: A): Record<string, unknown> => ({
  ...a,
  noteId: ID.test(str(a["noteId"])) ? str(a["noteId"]) : "",
  blockId: ID.test(str(a["blockId"])) ? str(a["blockId"]) : null,
  title: str(a["title"]).slice(0, 300),
});

/** The id of the innermost block around the caret (a paragraph in a list item, a heading, a task line). */
export function blockIdAt(state: EditorState): string | null {
  const { $from } = state.selection;
  if (state.selection instanceof NodeSelection) {
    const id = state.selection.node.attrs["id"];
    if (typeof id === "string" && id) return id;
  }
  for (let d = $from.depth; d > 0; d--) {
    const id = $from.node(d).attrs["id"];
    if (typeof id === "string" && id) return id;
  }
  return null;
}

/** Every link chip whose cached title differs from `titles` (one walk, on request only: never per keystroke). */
function staleTitles(
  doc: ProseNode,
  titles: Readonly<Record<string, string>>,
): { pos: number; title: string }[] {
  const out: { pos: number; title: string }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "noteLink") return !node.isText;
    const next = titles[str(node.attrs["noteId"])];
    if (typeof next === "string" && next !== node.attrs["title"])
      out.push({ pos, title: next.slice(0, 300) });
    return false;
  });
  return out;
}

/** `extendNodeSchema` runs for every node type: scope the plain-text hook to the chip. */
const plainText = (extension: { name: string }): Record<string, unknown> =>
  extension.name === "noteLink"
    ? { muharrirText: (node: { attrs: Record<string, unknown> }) => str(node.attrs["title"]) }
    : {};

/** Does a chip inserted over the selection need a space after it: not before a space or punctuation. */
function spaceAfter(state: EditorState): boolean {
  const { $to } = state.selection;
  const next = $to.parent.textBetween(
    $to.parentOffset,
    Math.min($to.parent.content.size, $to.parentOffset + 1),
    "",
    "\uFFFC",
  );
  return !/^[\s\p{P}]/u.test(next);
}

const autoSpaceKey = new PluginKey<number | null>("muharrirNoteLinkSpace");

/** Remember where the space a picked chip brought ends (the caret), when the insert added one. */
function markAutoSpace(tr: Transaction): true {
  const { $from, empty } = tr.selection;
  if (empty && $from.nodeBefore?.text?.endsWith(" ")) tr.setMeta(autoSpaceKey, $from.pos);
  return true;
}

/** Closing punctuation typed right after a picked chip's own space takes its place ("Cell biology," not "Cell biology ,"). */
const CLOSING = /^[.,;:!?)\]}،؛؟…]/u;

function autoSpacePlugin(): Plugin<number | null> {
  return new Plugin<number | null>({
    key: autoSpaceKey,
    state: {
      init: () => null,
      apply: (tr, at) => {
        const set = tr.getMeta(autoSpaceKey);
        if (typeof set === "number") return set;
        return tr.docChanged || tr.selectionSet ? null : at;
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        const at = autoSpaceKey.getState(view.state);
        if (at !== from || to !== from || !CLOSING.test(text)) return false;
        view.dispatch(view.state.tr.insertText(text, from - 1, to));
        return true;
      },
    },
  });
}

/** Write `[[` at the caret (after a space when it is mid-word) and open the trigger the picker listens to. */
function startPicker(state: EditorState, tr: Transaction): boolean {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) return false;
  const before =
    $from.parentOffset === 0 ? "" : state.doc.textBetween($from.pos - 1, $from.pos, "", "\uFFFC");
  const lead = before !== "" && !/\s/u.test(before) ? " " : "";
  tr.insertText(`${lead}[[`, $from.pos);
  openTriggerMeta(tr, "[", $from.pos + lead.length);
  return true;
}

/**
 * Links between notes: a `noteLink` chip with the note's id and its title (`[[` opens the picker in the React layer),
 * optionally to one block of it, plus "Copy link to block" for this document's own blocks.
 */
export const noteLink: FeatureDefinition<"noteLink", NoteLinkOptions> =
  /* @__PURE__ */ defineFeature<"noteLink", NoteLinkOptions>({
    id: "noteLink",
    group: "inline",
    requires: ["paragraph"],
    nodes: ["noteLink"],
    options: { open: null, href: null, blockHref: null, copy: null },
    keymap: {
      startNoteLink: {
        keys: ["Mod-Alt-l"],
        description: "Link to a note",
        command: "startNoteLink",
      },
      copyBlockLink: {
        keys: ["Mod-Alt-Shift-l"],
        description: "Copy link to block",
        command: "copyBlockLink",
      },
    },
    agent: {
      description: "An inline link to another note (a chip with the note's title).",
      attrs: {
        noteId: "target note id",
        blockId: "optional block id in the target",
        title: "the note's title",
      },
    },
    fidelity: [
      { format: "markdown", drops: ["noteId", "blockId"] },
      { format: "text", drops: ["noteId", "blockId"] },
    ],
    sanitize: { nodes: { noteLink: sanitizeNoteLink } },
    extensions: (ctx) => {
      const untitled = (): string => ctx.t.t("noteLink.untitled");
      const open = (node: ProseNode, newTab: boolean): boolean => {
        const noteId = str(node.attrs["noteId"]);
        if (!noteId || !ctx.options.open) return false;
        ctx.options.open({ noteId, blockId: str(node.attrs["blockId"]) || null, newTab });
        return true;
      };
      const copy = (state: EditorState, given?: string): boolean => {
        const blockId = given ?? blockIdAt(state);
        const href = blockId ? ctx.options.blockHref?.(blockId) : null;
        if (!blockId || !href || !ctx.options.copy) return false;
        ctx.options.copy(href, { blockId });
        return true;
      };
      return [
        KernelNodeBuilder.create({
          name: "noteLink",
          priority: 1050, // its click runs before the link feature's `a[href]` handler
          group: "inline",
          inline: true,
          atom: true,
          selectable: true,
          draggable: false,
          addAttributes() {
            const own = (parse: (el: HTMLElement) => unknown) => ({
              default: null,
              rendered: false,
              parseHTML: parse,
            });
            return {
              noteId: own((el) => el.getAttribute("data-note-id") ?? ""),
              blockId: own((el) => el.getAttribute("data-block-id")),
              title: own((el) => el.textContent ?? ""),
            };
          },
          parseHTML: () => [
            { tag: "a.muharrir-note-link[data-note-id]", priority: 1100 },
            { tag: "span.muharrir-note-link[data-note-id]" },
          ],
          renderHTML: ({ node, HTMLAttributes }) => {
            const noteId = str(node.attrs["noteId"]);
            const blockId = str(node.attrs["blockId"]) || null;
            const href = noteId ? (ctx.options.href?.({ noteId, blockId }) ?? null) : null;
            const title = str(node.attrs["title"]) || untitled();
            return [
              href ? "a" : "span",
              mergeAttributes(HTMLAttributes, {
                class: "muharrir-note-link",
                "data-note-id": noteId,
                ...(blockId ? { "data-block-id": blockId } : {}),
                ...(href ? { href, draggable: "false" } : {}),
                dir: "auto",
              }),
              title,
            ] as never; // as-ok: DOMOutputSpec
          },
          extendNodeSchema: plainText,
          addCommands() {
            return {
              insertNoteLink:
                (attrs: { noteId: string; title: string; blockId?: string | null }) =>
                ({ commands, state, tr }: CommandProps) =>
                  ID.test(attrs.noteId) &&
                  commands.insertContent([
                    {
                      type: "noteLink",
                      attrs: {
                        noteId: attrs.noteId,
                        blockId: attrs.blockId ?? null,
                        title: attrs.title,
                      },
                    },
                    // One space to type on, none when a space or punctuation already follows.
                    ...(spaceAfter(state) ? [{ type: "text", text: " " }] : []),
                  ]) &&
                  markAutoSpace(tr),
              startNoteLink:
                () =>
                ({ state, tr }: CommandProps) =>
                  startPicker(state, tr),
              refreshNoteTitles:
                (titles: Readonly<Record<string, string>>) =>
                ({ tr }: CommandProps) => {
                  const stale = staleTitles(tr.doc, titles);
                  for (const s of stale) tr.setNodeAttribute(s.pos, "title", s.title);
                  if (stale.length > 0) tr.setMeta("addToHistory", false);
                  return stale.length > 0;
                },
              copyBlockLink:
                (blockId?: string) =>
                ({ state }: CommandProps) =>
                  copy(state, blockId),
            };
          },
          addKeyboardShortcuts() {
            return {
              "Mod-Alt-l": () => runCommand(this.editor, "startNoteLink"),
              "Mod-Alt-Shift-l": () => copy(this.editor.state),
              Enter: () => {
                const sel = this.editor.state.selection;
                return (
                  sel instanceof NodeSelection &&
                  sel.node.type.name === "noteLink" &&
                  open(sel.node, false)
                );
              },
            };
          },
          addProseMirrorPlugins() {
            // A chip has no caret inside: a click opens it (Ctrl/Cmd or middle click in a new tab), edited or not.
            const onClick = (view: EditorView, event: MouseEvent): boolean => {
              const el =
                event.target instanceof Element
                  ? event.target.closest(".muharrir-note-link[data-note-id]")
                  : null;
              if (!el || !view.dom.contains(el) || event.button > 1) return false;
              const pos = view.posAtDOM(el, 0);
              const node = view.state.doc.nodeAt(pos);
              if (
                node?.type.name !== "noteLink" ||
                !open(node, event.ctrlKey || event.metaKey || event.button === 1)
              )
                return false;
              event.preventDefault();
              return true;
            };
            return [
              new Plugin({
                key: new PluginKey("muharrirNoteLinkClick"),
                props: { handleDOMEvents: { click: onClick, auxclick: onClick } },
              }),
              autoSpacePlugin(),
            ];
          },
          markdownTokenName: "muharrir-note-link",
          renderMarkdown: (node) => `[[${str(node.attrs?.["title"]).replace(/[[\]]/g, "")}]]`,
        }),
      ];
    },
  });
