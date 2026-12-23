import {
  type EditorState,
  type EditorView,
  Plugin,
  type PluginKey,
  type Transaction,
} from "../kernel/index.ts";
import { changedRanges, isRemote } from "./transactions.ts";

/** A range of the document (positions). */
export type DocRange = readonly [number, number];

/** What a text-driven mark (`#tag`, `@due`) needs once its scanner chunk is here. */
export interface MarkScanner {
  /** Steps that make the marks of the blocks a group of transactions touched right, or `null`. */
  readonly sync: (
    transactions: readonly Transaction[],
    oldState: EditorState,
    newState: EditorState,
  ) => Transaction | null;
  /** Steps that make the marks of every textblock overlapping `ranges` right (edits made before the chunk came). */
  readonly rescan: (state: EditorState, ranges: readonly DocRange[]) => Transaction | null;
}

/** A chunk loaded once and shared by every editor: `peek` is the module once it is here. */
export interface LazyChunk<M> {
  readonly peek: () => M | null;
  readonly load: () => Promise<M>;
}

/**
 * Wrap a dynamic `import()` so it runs once (a failed fetch is tried again next time) and its module can be read
 * synchronously after.
 *
 * @example
 * const scan = lazyChunk(() => import("./scan.ts"));
 * await scan.load(); scan.peek(); // the module
 * @since 1.0.0
 */
export function lazyChunk<M>(importer: () => Promise<M>): LazyChunk<M> {
  let loaded: M | null = null;
  let loading: Promise<M> | null = null;
  return {
    peek: () => loaded,
    load: () => {
      loading ??= importer().then(
        (m) => {
          loaded = m;
          return m;
        },
        (error: unknown) => {
          loading = null;
          throw error;
        },
      );
      return loading;
    },
  };
}

/** Did any of these come from another client? */
export const fromRemote = (transactions: readonly Transaction[]): boolean =>
  transactions.some(isRemote);

const STRONG =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]|\p{L}/u;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * The direction of the first strong letter of `text`, or `null` when it has none (digits, marks, spaces). A marked
 * token (`#tag`, `@due`) is laid out in it (`?? "ltr"`: a date is left to right) and carries it as `dir`, so the
 * token is isolated: `@2026-12-10` inside Arabic must not read `10-12-2026@`, and `#exam` must keep its `#` in front.
 */
export function strongDir(text: string): "rtl" | "ltr" | null {
  const first = STRONG.exec(text)?.[0];
  return first === undefined ? null : RTL.test(first) ? "rtl" : "ltr";
}

const MAX_RANGES = 32;

/** Map ranges through a transaction and add its own; many become one span (a rescan stays one walk). */
function track(ranges: readonly DocRange[], tr: Transaction): DocRange[] {
  const next = [
    ...ranges.map(([a, b]): DocRange => [tr.mapping.map(a, -1), tr.mapping.map(b, 1)]),
    ...(fromRemote([tr]) ? [] : changedRanges(tr)), // another client's text is theirs to mark
  ];
  if (next.length <= MAX_RANGES) return next;
  return [[Math.min(...next.map((r) => r[0])), Math.max(...next.map((r) => r[1]))]];
}

/** Did this transaction write `char` (typed, pasted), or does the caret's block now hold one? */
function wrote(tr: Transaction, state: EditorState, char: string): boolean {
  if (state.selection.$head.parent.textContent.includes(char)) return true;
  const size = state.doc.content.size;
  return changedRanges(tr).some(([a, b]) =>
    state.doc.textBetween(Math.max(0, a), Math.min(size, b), "\n", "￼").includes(char),
  );
}

const RESCAN = "rescan";

/**
 * The plugin of a mark kept in step with the text (`#tag`, `@due`) whose scanner is a chunk of its own: nothing is
 * fetched until the editor first sees `trigger`; edits from then until the chunk arrives are remembered (mapped
 * through later edits) and scanned once it is here, outside history. With the chunk already loaded it is the
 * scanner's own `appendTransaction`.
 *
 * @example
 * lazyMarkPlugin(new PluginKey("tag"), "#", chunk, (m) => m.tagScanner(type));
 * @since 1.0.0
 */
export function lazyMarkPlugin<M>(
  key: PluginKey<readonly DocRange[] | null>,
  trigger: string,
  chunk: LazyChunk<M>,
  make: (module: M) => MarkScanner,
): Plugin<readonly DocRange[] | null> {
  let scanner: MarkScanner | null = null;
  /** The scanner, once this editor or any other has fetched the chunk. */
  const current = (): MarkScanner | null => {
    const ready = scanner ? null : chunk.peek();
    if (ready) scanner = make(ready);
    return scanner;
  };
  let view: EditorView | null = null;
  let asking = false;
  const fetch = (): void => {
    if (asking) return;
    asking = true;
    chunk.load().then(
      (m) => {
        scanner ??= make(m);
        const v = view;
        if (v && !v.isDestroyed && key.getState(v.state))
          v.dispatch(v.state.tr.setMeta(key, RESCAN).setMeta("addToHistory", false));
      },
      () => {
        asking = false; // offline: the next edit asks again
      },
    );
  };
  return new Plugin<readonly DocRange[] | null>({
    key,
    state: {
      init: () => null,
      apply(tr, pending, _old, state) {
        if (tr.getMeta(key) === "done") return null;
        if (pending) return tr.docChanged ? track(pending, tr) : pending;
        if (!tr.docChanged || current() || fromRemote([tr]) || !wrote(tr, state, trigger))
          return null;
        return changedRanges(tr);
      },
    },
    view(editorView) {
      view = editorView;
      return {
        update(v) {
          if (key.getState(v.state)) fetch(); // remembered edits: fetch (or, when here, rescan)
        },
        destroy() {
          view = null;
        },
      };
    },
    appendTransaction(transactions, oldState, newState) {
      const scanner = current();
      if (!scanner) return null;
      const pending = key.getState(newState);
      if (!pending) return scanner.sync(transactions, oldState, newState);
      const tr = scanner.rescan(newState, pending) ?? newState.tr;
      return tr.setMeta(key, "done").setMeta("addToHistory", false);
    },
  });
}
