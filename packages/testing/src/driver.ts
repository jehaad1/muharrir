import type { JSONObject, MuharrirEditor } from "@muharrir/core";

/** Modifiers for {@link press}. `mod` maps to Ctrl (the test environments are non-Apple). */
export interface Modifiers {
  readonly shift?: boolean;
  readonly mod?: boolean;
  readonly alt?: boolean;
}

/**
 * Press a key on a mounted editor exactly as the browser would deliver it (a `keydown` on the surface).
 * Returns `true` when an editor handler consumed it (`preventDefault`), `false` when it would reach the browser.
 */
export function press(editor: MuharrirEditor, key: string, mods: Modifiers = {}): boolean {
  const view = editor.tiptap.view;
  const event = new KeyboardEvent("keydown", {
    key,
    shiftKey: mods.shift ?? false,
    ctrlKey: mods.mod ?? false,
    altKey: mods.alt ?? false,
    bubbles: true,
    cancelable: true,
  });
  // jsdom reports exceptions thrown inside event listeners asynchronously; surface them to the caller instead.
  let failure: unknown;
  const win = view.dom.ownerDocument.defaultView;
  const onError = (e: ErrorEvent): void => {
    failure ??= e.error ?? e.message;
    e.preventDefault();
  };
  win?.addEventListener("error", onError);
  try {
    view.dom.dispatchEvent(event);
  } finally {
    win?.removeEventListener("error", onError);
  }
  if (failure) throw failure instanceof Error ? failure : new Error(String(failure));
  return event.defaultPrevented;
}

/**
 * Type text through the same path as native input (text-input handlers → input rules → plain insertion).
 * @example
 * ```tsx
 * import { createEditor } from "@muharrir/core";
 * import { press, type } from "@muharrir/testing";
 *
 * const editor = createEditor({ preset: "blocks" });
 * type(editor, "# Title");
 * press(editor, "Enter");
 * ```
 */
export function type(editor: MuharrirEditor, text: string): void {
  const view = editor.tiptap.view;
  for (const char of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp("handleTextInput", (f) =>
      f(view, from, to, char, () => view.state.tr.insertText(char, from, to)),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
  }
}

/** Put the caret inside the first text block containing `needle`, right after it (or before when `where` is "before"). */
export function caretIn(
  editor: MuharrirEditor,
  needle: string,
  where: "before" | "after" = "after",
): void {
  const { doc } = editor.tiptap.state;
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0 || !node.isText || !node.text) return;
    const at = node.text.indexOf(needle);
    if (at >= 0) found = pos + at + (where === "after" ? needle.length : 0);
  });
  if (found < 0) throw new Error(`caretIn: "${needle}" not found`);
  editor.selection.set(found);
}

/**
 * Select the text `needle` (first occurrence).
 * @example
 * ```tsx
 * import { selectText } from "@muharrir/testing";
 *
 * selectText(editor, "word");
 * editor.commands.toggleBold();
 * ```
 */
export function selectText(editor: MuharrirEditor, needle: string): void {
  const { doc } = editor.tiptap.state;
  let from = -1;
  doc.descendants((node, pos) => {
    if (from >= 0 || !node.isText || !node.text) return;
    const at = node.text.indexOf(needle);
    if (at >= 0) from = pos + at;
  });
  if (from < 0) throw new Error(`selectText: "${needle}" not found`);
  editor.selection.set(from, from + needle.length);
}

const SHORT: Readonly<Record<string, string>> = {
  paragraph: "p",
  bulletList: "ul",
  orderedList: "ol",
  taskList: "tl",
  listItem: "li",
  taskItem: "ti",
  blockquote: "q",
  codeBlock: "code",
  divider: "hr",
  callout: "callout",
  toggleSummary: "summary",
  toggleContent: "body",
};

/** Compact structural outline: `doc[h2"Title" p"text" ul[li[p"a"]]]` (marks and ids omitted). */
export function outline(editor: MuharrirEditor | JSONObject): string {
  const json: JSONObject =
    typeof (editor as MuharrirEditor).getJSON === "function"
      ? (editor as MuharrirEditor).getJSON()
      : (editor as JSONObject);
  const render = (node: JSONObject): string => {
    const type = String(node["type"]);
    if (type === "text") return JSON.stringify(node["text"]);
    if (type === "hardBreak") return "\\n";
    const attrs = (node["attrs"] ?? {}) as Record<string, unknown>;
    let label = type === "heading" ? `h${String(attrs["level"] ?? 1)}` : (SHORT[type] ?? type);
    if (type === "taskItem" && attrs["checked"] === true) label += "+";
    if (typeof attrs["indent"] === "number") label += `>${attrs["indent"]}`;
    const children = (node["content"] ?? []) as JSONObject[];
    if (children.length === 0)
      return type === "paragraph" || type === "heading" ? `${label}""` : label;
    const inline = children.every((c) => c["type"] === "text" || c["type"] === "hardBreak");
    if (inline) {
      const text = children.map((c) => (c["type"] === "text" ? String(c["text"]) : "\\n")).join("");
      return `${label}${JSON.stringify(text)}`;
    }
    return `${label}[${children.map(render).join(" ")}]`;
  };
  const root = json as JSONObject;
  return `doc[${((root["content"] ?? []) as JSONObject[]).map(render).join(" ")}]`;
}

/** Where the selection is, readable: `"Hel|lo"` (caret), `"[sel]ected"` (range), `node:divider`, `blocks:2`. */
export function where(editor: MuharrirEditor): string {
  const state = editor.tiptap.state;
  const sel = state.selection;
  const json = sel.toJSON() as { type: string };
  if (json.type === "muharrirBlockRange") {
    const ranged = sel as unknown as { blocks: readonly unknown[] };
    return `blocks:${ranged.blocks.length}`;
  }
  if (json.type === "node")
    return `node:${(sel as unknown as { node: { type: { name: string } } }).node.type.name}`;
  if (json.type === "all") return "all";
  const { $from, $to, empty } = sel;
  if (!$from.parent.isTextblock) return `at:${sel.from}`;
  const text = $from.parent.textContent;
  if (empty) return `${text.slice(0, $from.parentOffset)}|${text.slice($from.parentOffset)}`;
  if ($from.parent === $to.parent) {
    return `${text.slice(0, $from.parentOffset)}[${text.slice($from.parentOffset, $to.parentOffset)}]${text.slice($to.parentOffset)}`;
  }
  return `range:${sel.from}-${sel.to}`;
}

/**
 * Backspace as a browser would run it: a Muharrir handler if one claims the key, otherwise the native deletion of the
 * selection or of the character before the caret (jsdom has no native editing).
 */
export function backspace(editor: MuharrirEditor): void {
  if (press(editor, "Backspace")) return;
  const view = editor.tiptap.view;
  const { from, to, empty } = view.state.selection;
  if (!empty) view.dispatch(view.state.tr.deleteRange(from, to));
  else if (from > 0) view.dispatch(view.state.tr.delete(from - 1, from));
}
