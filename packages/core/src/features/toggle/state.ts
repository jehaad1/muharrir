import { REVEAL_META, REVEAL_RESTORE_META } from "../../internal/reveal.ts";
import { changedRanges } from "../../internal/transactions.ts";
import {
  Decoration,
  DecorationSet,
  type EditorState,
  Plugin,
  PluginKey,
  type ProseNode,
  Selection,
  type Transaction,
} from "../../kernel/index.ts";

/** Per-viewer open/closed state of toggles (`ToggleAttrs.open === null`), keyed by block id. */
export interface ToggleState {
  readonly open: ReadonlySet<string>;
  /** Decorations (`data-open`) for expanded toggles; the node view and CSS react to them. */
  readonly decorations: DecorationSet;
  /** The open state lives in the document (`open` attribute) instead of per viewer. */
  readonly persist: boolean;
  /** Toggles opened by a reveal (search, anchors) rather than by the user: closed again when the reveal ends. */
  readonly revealed: ReadonlySet<string>;
}

/** Plugin key of the toggle state. */
export const toggleStateKey: PluginKey<ToggleState> = new PluginKey("muharrirToggleState");

interface ToggleMeta {
  readonly id: string;
  readonly open: boolean;
  /** Opened by a reveal, not by the user. */
  readonly system?: boolean;
}

/** Is this toggle currently expanded for this viewer (or in the document when `persist`)? */
export function isToggleOpen(state: EditorState, node: ProseNode): boolean {
  const persist = toggleStateKey.getState(state)?.persist ?? false;
  if (persist && node.attrs["open"] !== null) return node.attrs["open"] === true;
  const id = node.attrs["id"];
  return typeof id === "string" && (toggleStateKey.getState(state)?.open.has(id) ?? false);
}

/** Open or close the toggle at `pos` in transaction `tr` (view state, or the `open` attribute when `persist`). */
export function setToggleOpen(
  state: EditorState,
  tr: Transaction,
  pos: number,
  open: boolean,
  system = false,
): Transaction {
  const persist = toggleStateKey.getState(state)?.persist ?? false;
  const node = tr.doc.nodeAt(pos);
  if (node?.type.name !== "toggle") return tr;
  if (persist) {
    tr.setNodeAttribute(pos, "open", open);
    return tr;
  }
  const id = node.attrs["id"];
  if (typeof id !== "string") return tr;
  const meta: ToggleMeta = system ? { id, open, system } : { id, open };
  const existing = (tr.getMeta(toggleStateKey) as ToggleMeta[] | undefined) ?? [];
  return tr.setMeta(toggleStateKey, [...existing, meta]);
}

/** Position of the toggle that contains `pos` inside its content, if any (the toggle itself for the summary). */
export function toggleAround(
  doc: ProseNode,
  pos: number,
): { pos: number; node: ProseNode; inBody: boolean } | null {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name === "toggle") {
      return {
        pos: $pos.before(d),
        node,
        inBody: $pos.depth > d && $pos.node(d + 1).type.name === "toggleContent",
      };
    }
  }
  return null;
}

const isExpanded = (node: ProseNode, open: ReadonlySet<string>, persist: boolean): boolean => {
  const id = node.attrs["id"];
  return persist && node.attrs["open"] !== null
    ? node.attrs["open"] === true
    : typeof id === "string" && open.has(id);
};

const expandedDecoration = (node: ProseNode, pos: number): Decoration =>
  Decoration.node(pos, pos + node.nodeSize, { "data-open": "" });

/** Decorations for every expanded toggle: a full scan, so only used at init and when the open set changes. */
function decorate(doc: ProseNode, open: ReadonlySet<string>, persist: boolean): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) return false;
    if (node.type.name === "toggle" && isExpanded(node, open, persist))
      decorations.push(expandedDecoration(node, pos));
    return true;
  });
  return DecorationSet.create(doc, decorations);
}

/**
 * Keep decorations in step with a document change WITHOUT scanning the document: existing decorations are mapped
 * through the transaction, and only the changed ranges are inspected for newly (re)appearing expanded toggles
 * (undo of a delete, paste, move). Cost ∝ the edit, not the document (docs/internals/performance.md §3.2).
 */
function mapDecorations(tr: Transaction, value: ToggleState): DecorationSet {
  let decorations = value.decorations.map(tr.mapping, tr.doc);
  if (value.open.size === 0) return decorations;
  const add: Decoration[] = [];
  for (const [from, to] of changedRanges(tr)) {
    tr.doc.nodesBetween(Math.max(0, from), Math.min(tr.doc.content.size, to), (node, pos) => {
      if (node.isTextblock) return false;
      if (node.type.name === "toggle" && isExpanded(node, value.open, false)) {
        const have = decorations
          .find(pos, pos + node.nodeSize)
          .some((d) => d.from === pos && d.to === pos + node.nodeSize);
        if (!have) add.push(expandedDecoration(node, pos));
      }
      return true;
    });
  }
  if (add.length > 0) decorations = decorations.add(tr.doc, add);
  return decorations;
}

/** Ids of the toggles whose body contains the selection (they must stay open). */
function togglesAround(doc: ProseNode, selection: Selection): Set<string> {
  const ids = new Set<string>();
  for (const pos of [selection.from, selection.to]) {
    const $pos = doc.resolve(Math.min(pos, doc.content.size));
    for (let d = $pos.depth; d > 0; d--) {
      const node = $pos.node(d);
      const id = node.attrs["id"];
      if (node.type.name === "toggle" && typeof id === "string") ids.add(id);
    }
  }
  return ids;
}

/** A transaction that opens the closed toggles around a position some transaction asked to reveal, or `null`. */
function revealTransaction(
  transactions: readonly Transaction[],
  state: EditorState,
): Transaction | null {
  let target: number | null = null;
  transactions.forEach((tr, i) => {
    const pos = tr.getMeta(REVEAL_META) as number | undefined;
    if (typeof pos !== "number") return;
    let mapped = pos;
    for (const later of transactions.slice(i + 1)) mapped = later.mapping.map(mapped);
    target = mapped;
  });
  if (target === null) return null;
  const $pos = state.doc.resolve(Math.min(Math.max(0, target), state.doc.content.size));
  let tr = state.tr;
  let opened = false;
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name === "toggle" && !isToggleOpen(state, node)) {
      tr = setToggleOpen(state, tr, $pos.before(d), true, true);
      opened = true;
    }
  }
  return opened ? tr.setMeta("addToHistory", false) : null;
}

/** The plugin: tracks open toggles and keeps the selection out of closed (hidden) bodies. */
export function toggleStatePlugin(persist: boolean): Plugin<ToggleState> {
  return new Plugin<ToggleState>({
    key: toggleStateKey,
    state: {
      init: (_config, state) => ({
        open: new Set<string>(),
        persist,
        revealed: new Set<string>(),
        decorations: decorate(state.doc, new Set(), persist),
      }),
      apply(tr, value) {
        const metas = tr.getMeta(toggleStateKey) as ToggleMeta[] | undefined;
        const restore = tr.getMeta(REVEAL_RESTORE_META) === true;
        if (!metas && !restore && !tr.docChanged) return value;
        let open = value.open;
        let revealed = value.revealed;
        if (metas) {
          const nextOpen = new Set(open);
          const nextRevealed = new Set(revealed);
          for (const m of metas) {
            if (m.open) nextOpen.add(m.id);
            else nextOpen.delete(m.id);
            // A reveal marks what it opened; any later manual change makes the toggle the user's.
            if (m.open && m.system === true && !open.has(m.id)) nextRevealed.add(m.id);
            else nextRevealed.delete(m.id);
          }
          open = nextOpen;
          revealed = nextRevealed;
        }
        if (restore && revealed.size > 0) {
          const keep = togglesAround(tr.doc, tr.selection);
          const nextOpen = new Set(open);
          const nextRevealed = new Set<string>();
          for (const id of revealed) {
            if (keep.has(id)) nextRevealed.add(id);
            else nextOpen.delete(id);
          }
          open = nextOpen;
          revealed = nextRevealed;
        }
        // An open-set change or the persisted `open` attribute (an AttrStep has an empty StepMap) needs a rescan;
        // ordinary edits only map the decorations.
        const rescan = metas !== undefined || restore || value.persist;
        return {
          open,
          persist: value.persist,
          revealed,
          decorations: rescan
            ? decorate(tr.doc, open, value.persist)
            : mapDecorations(tr, { ...value, open }),
        };
      },
    },
    props: {
      decorations: (state) => toggleStateKey.getState(state)?.decorations ?? null,
    },
    // Invariant (docs/internals/behaviors.md §2): the selection is never inside hidden content — move it to the end of the summary.
    appendTransaction(transactions, _old, state) {
      const reveal = revealTransaction(transactions, state);
      if (reveal) return reveal;
      if (
        !transactions.some((tr) => tr.getMeta(toggleStateKey) || tr.selectionSet || tr.docChanged)
      )
        return null;
      const { $from, $to } = state.selection;
      for (const $p of [$from, $to]) {
        const hit = toggleAround(state.doc, $p.pos);
        if (hit?.inBody && !isToggleOpen(state, hit.node)) {
          const summaryEnd = hit.pos + 1 + (hit.node.firstChild?.nodeSize ?? 2) - 1;
          return state.tr.setSelection(Selection.near(state.doc.resolve(summaryEnd), -1));
        }
      }
      return null;
    },
  });
}
