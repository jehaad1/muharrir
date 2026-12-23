import {
  type EditorState,
  Plugin,
  PluginKey,
  type ProseNode,
  ReplaceStep,
  type Transaction,
} from "../../kernel/index.ts";

/** An open typed trigger (`/` slash menu, `@` mention …): where it started and what was typed after it. */
export interface TriggerInfo {
  /** The trigger character. */
  readonly trigger: string;
  /** Position of the trigger character. */
  readonly from: number;
  /** Caret position (end of the query). */
  readonly to: number;
  /** Text typed after the trigger character. */
  readonly query: string;
}

/** Plugin key holding the open trigger (or `null`). */
export const triggerKey: PluginKey<TriggerInfo | null> = new PluginKey("muharrirTrigger");
const CLOSE = "muharrir:trigger-close";
const OPEN = "muharrir:trigger-open";

/** Close the open trigger in `tr` (text stays; Esc semantics, `docs/internals/behaviors.md §4.11`). */
export function closeTriggerMeta(tr: Transaction): Transaction {
  return tr.setMeta(CLOSE, true);
}

/** Does `tr` close the open trigger (Esc, a click away, a pick)? */
export const closesTrigger = (tr: Transaction): boolean => tr.getMeta(CLOSE) === true;

/**
 * Open a trigger in `tr` for a character the same transaction wrote at `from` (a command that types `[[` for the
 * person). Typed triggers open by themselves; this is for text inserted in one step.
 */
export function openTriggerMeta(tr: Transaction, trigger: string, from: number): Transaction {
  return tr.setMeta(OPEN, { trigger, from });
}

const insertedChar = (tr: Transaction): { char: string; pos: number } | null => {
  if (tr.steps.length !== 1) return null;
  const step = tr.steps[0];
  if (!(step instanceof ReplaceStep) || step.from !== step.to) return null;
  const node = step.slice.content.firstChild;
  if (step.slice.content.childCount !== 1 || !node?.isText || node.text?.length !== 1) return null;
  return { char: node.text, pos: step.from };
};

const blocksTrigger = (state: EditorState, pos: number): boolean => {
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.isTextblock || $pos.parent.type.spec.code) return true;
  // Not inside code or links, and only at the start of a block or after whitespace (never mid-word: `a/b`).
  if ($pos.marks().some((m) => m.type.spec.code || m.type.name === "link")) return true;
  const before = $pos.parentOffset === 0 ? "" : state.doc.textBetween(pos - 1, pos, "", "￼");
  return before !== "" && !/\s/.test(before);
};

/** Marks a typed token becomes once its words are finished (`@tomorrow ` → `due`, `#exam ` → `tag`). */
const isToken = (name: string): boolean => name === "due" || name === "tag";

/**
 * Has the text after the trigger become a committed token that ends before the caret? Then the trigger is finished
 * and Enter is an ordinary Enter again ("@tomorrow " closes; "@next fri", not a date yet, stays open).
 */
const finished = (state: EditorState, from: number, to: number): boolean => {
  const token = state.doc.nodeAt(from)?.marks.find((m) => isToken(m.type.name));
  return token !== undefined && !token.isInSet(state.doc.resolve(to).marks());
};

function query(state: EditorState, prev: TriggerInfo, from: number): TriggerInfo | null {
  const sel = state.selection;
  if (!sel.empty || sel.from <= from) return null;
  const $from = state.doc.resolve(from);
  if (!$from.parent.isTextblock || sel.$from.parent !== $from.parent) return null;
  if (state.doc.textBetween(from, from + 1, "", "￼") !== prev.trigger) return null;
  if (finished(state, from, sel.from)) return null;
  const text = state.doc.textBetween(from + 1, sel.from, "", "￼");
  return { trigger: prev.trigger, from, to: sel.from, query: text };
}

/** Track typed triggers; the UI layer renders the menu and reads the state through `editor.trigger`. */
export function triggerPlugin(triggers: readonly string[]): Plugin<TriggerInfo | null> {
  return new Plugin<TriggerInfo | null>({
    key: triggerKey,
    state: {
      init: () => null,
      apply(tr, prev, _old, state) {
        if (tr.getMeta(CLOSE)) return null;
        const opened = tr.getMeta(OPEN) as { trigger: string; from: number } | undefined; // as-ok: our own meta
        if (opened) return query(state, { ...opened, to: opened.from + 1, query: "" }, opened.from);
        if (prev) {
          const from = tr.mapping.map(prev.from, -1);
          return query(state, prev, from);
        }
        if (!tr.docChanged || tr.getMeta("composition") !== undefined) return null;
        const typed = insertedChar(tr);
        if (!typed || !triggers.includes(typed.char)) return null;
        const mapped = tr.mapping.map(typed.pos, -1);
        if (blocksTrigger(state, mapped)) return null;
        return query(
          state,
          { trigger: typed.char, from: mapped, to: mapped + 1, query: "" },
          mapped,
        );
      },
    },
  });
}

/** The open trigger of `state`, if any. */
export function currentTrigger(state: EditorState): TriggerInfo | null {
  return triggerKey.getState(state) ?? null;
}

export type { ProseNode };
