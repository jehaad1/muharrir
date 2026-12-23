import { nativeCaretEvents } from "./native-caret.ts";
import { EditorState, type ProseNode, type Schema, type Transaction } from "./pm.ts";
import { type AnyExtension, getSchema, type JSONContent, TiptapEditor } from "./tiptap.ts";

/** An engine extension (opaque to everything outside `kernel/`). */
export type KernelExtension = AnyExtension;

/** Options for {@link createKernel}. */
export interface KernelOptions {
  readonly extensions: readonly KernelExtension[];
  /** Initial ProseMirror doc JSON (already validated/normalized by the caller). */
  readonly content: JSONContent | null;
  readonly editable: boolean;
  /** DOM mount point; omit for headless (no DOM required). */
  readonly element?: HTMLElement | null;
  /** Enable markdown-style input rules (needs a DOM; off headless). */
  readonly inputRules?: boolean;
  /** Attributes of the contenteditable element (re-evaluated on every view update). */
  readonly attributes?: (state: EditorState) => Readonly<Record<string, string>>;
}

/** Pixels kept free around the caret when it scrolls into view. */
export interface ScrollMargin {
  readonly top: number;
  readonly bottom: number;
}

/** The thin Muharrir-owned view of the engine instance. */
export interface Kernel {
  readonly schema: Schema;
  readonly state: EditorState;
  readonly isDestroyed: boolean;
  /** The raw TipTap editor (documented escape hatch). */
  readonly tiptap: TiptapEditor;
  /** Transaction counters: `attempted` increments for every dispatch, `applied` only when no plugin filtered it. */
  readonly stats: { readonly attempted: number; readonly applied: number };
  /** Returns `false` when a plugin vetoed the transaction (mode guard, limits). */
  dispatch(tr: Transaction): boolean;
  /**
   * Replace the whole document and **reset every plugin state** (undo history, id index, view state) without a
   * transaction: used by `setContent` so old undo steps can never apply to unrelated content.
   */
  replaceDoc(doc: ProseNode): void;
  setEditable(editable: boolean): void;
  /** Margin kept free around the caret when it is scrolled into view (sticky headers, docked toolbar, keyboard). */
  setScrollMargin(margin: ScrollMargin): void;
  /** Attach the view to a DOM element (idempotent). Safe across React StrictMode mount cycles. */
  mount(element: HTMLElement): void;
  /** Detach the view but keep the state (can be mounted again). */
  unmount(): void;
  readonly isMounted: boolean;
  /** `appended` = transactions added by plugins' `appendTransaction` (e.g. id repair), in order. */
  onTransaction(
    cb: (p: { transaction: Transaction; appended: readonly Transaction[] }) => void,
  ): () => void;
  destroy(): void;
}

/** Build a schema from extensions without creating an editor (works headless; used by validators). */
export function buildSchema(extensions: readonly KernelExtension[]): Schema {
  return getSchema([...extensions]);
}

/** Create the engine instance. Pure state in Node; a mounted view when `element` is given. */
export function createKernel(options: KernelOptions): Kernel {
  const editor = new TiptapEditor({
    element: options.element ?? null,
    extensions: [...options.extensions],
    ...(options.content ? { content: options.content } : {}),
    editable: options.editable,
    injectCSS: false,
    enableInputRules: options.inputRules ?? false,
    enablePasteRules: options.inputRules ?? false,
    enableCoreExtensions: true,
    emitContentError: false,
    parseOptions: { preserveWhitespace: "full" },
    editorProps: {
      ...(options.attributes ? { attributes: options.attributes } : {}),
      handleDOMEvents: nativeCaretEvents(),
    },
  });
  if (!options.element) {
    // Headless TipTap builds its state without plugins (they are installed when a view is created);
    // install them so ids, history, guards and every feature plugin behave identically without a DOM.
    editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }));
  }
  let mountedEl: HTMLElement | null = options.element ?? null;
  // TipTap reports `isDestroyed` for a never-mounted (headless) editor too, so track destruction ourselves.
  let destroyed = false;
  const stats = { attempted: 0, applied: 0 };
  // The caret's scrolling (EC-BHV-21) is its own chunk, fetched once a view exists; the host's margin is read per scroll.
  let margin: ScrollMargin = { top: 5, bottom: 5 };
  const scrollWhenReady = (): void => {
    void import("./scroll-caret.ts").then((m) => {
      if (!destroyed && mountedEl) m.installCaretScroll(editor.view, () => margin);
    });
  };
  if (mountedEl) scrollWhenReady();
  editor.on("beforeTransaction", () => {
    stats.attempted++;
  });
  editor.on("transaction", () => {
    stats.applied++;
  });
  return {
    stats,
    get schema() {
      return editor.schema;
    },
    get state() {
      return editor.state;
    },
    get isDestroyed() {
      return destroyed;
    },
    tiptap: editor,
    dispatch(tr) {
      const applied = stats.applied;
      editor.view.dispatch(tr);
      return stats.applied > applied;
    },
    replaceDoc(doc) {
      const state = EditorState.create({ doc, plugins: editor.state.plugins });
      editor.view.updateState(state);
    },
    setEditable(editable) {
      editor.setEditable(editable, false);
    },
    setScrollMargin(next) {
      margin = next;
    },
    mount(element) {
      if (destroyed || mountedEl === element) return;
      if (mountedEl) editor.unmount();
      editor.mount(element);
      mountedEl = element;
      scrollWhenReady();
    },
    unmount() {
      if (!mountedEl || destroyed) return;
      editor.unmount();
      mountedEl = null;
    },
    get isMounted() {
      return mountedEl !== null;
    },
    onTransaction(cb) {
      const handler = (p: {
        transaction: Transaction;
        appendedTransactions: Transaction[];
      }): void => cb({ transaction: p.transaction, appended: p.appendedTransactions });
      editor.on("transaction", handler);
      return () => editor.off("transaction", handler);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      mountedEl = null;
      editor.destroy();
    },
  };
}
