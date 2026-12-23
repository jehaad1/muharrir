import { closeHistory, NodeSelection, type ProseNode, Selection } from "../../kernel/index.ts";
import type { DomNodeView, ToggleViewProps } from "../toggle/node-view.ts";
import { ownerDocument } from "../toggle/node-view.ts";
import type { IslandAttrs, IslandHost, IslandRegistry, NestedBlockConfig } from "./registry.ts";

/** What the island node view needs from the engine's node-view props. */
export interface IslandViewProps {
  readonly node: ProseNode;
  readonly editor: ToggleViewProps["editor"] & {
    readonly view: import("../../kernel/index.ts").EditorView;
    readonly isEditable: boolean;
  };
  getPos(): number | undefined;
}

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

const attrsOf = (node: ProseNode, fallbackPreset: string): IslandAttrs => ({
  id: str(node.attrs["id"]),
  doc: (node.attrs["doc"] as IslandAttrs["doc"]) ?? null, // as-ok: sanitized on load
  docId: str(node.attrs["docId"]),
  title: str(node.attrs["title"]),
  preview: str(node.attrs["preview"]),
  preset: str(node.attrs["preset"]) ?? fallbackPreset,
  label: str(node.attrs["label"]),
});

/** Plain text of a child document, for the preview and static exports (never executes or renders anything). */
export function previewText(doc: unknown, limit = 500): string {
  const out: string[] = [];
  let size = -1;
  const walk = (node: unknown, depth: number): void => {
    if (depth > 64 || size > limit || !node || typeof node !== "object") return;
    const n = node as { text?: unknown; content?: unknown };
    if (typeof n.text === "string") {
      out.push(n.text);
      size += n.text.length + 1;
    }
    if (Array.isArray(n.content)) for (const c of n.content) walk(c, depth + 1);
  };
  walk(doc, 0);
  return out.join(" ").slice(0, limit);
}

/**
 * Editing view of an island (`docs/internals/nested-editors.md §4`): a frame (`role=group`) with a `contenteditable=false` host that the UI layer
 * mounts the child editor into. Region-aware: events inside the host belong to the child only (`stopEvent`), DOM changes
 * inside it are never parsed by the parent (`ignoreMutation`). Until a child editor mounts, a text preview is shown.
 */
export function islandView(
  props: IslandViewProps,
  registry: IslandRegistry,
  label: string,
  config: NestedBlockConfig,
): DomNodeView {
  const doc = ownerDocument(props.editor);
  const dom = doc.createElement("section");
  dom.className = "muharrir-island";
  dom.setAttribute("role", "group");
  const host = doc.createElement("div");
  host.className = "muharrir-island__host";
  host.contentEditable = "false";
  const preview = doc.createElement("div");
  preview.className = "muharrir-island__preview";
  host.append(preview);
  dom.append(host);
  let node = props.node;
  let selected = false;
  const read = (): IslandAttrs => attrsOf(node, config.preset);
  const sync = (): void => {
    const a = read();
    dom.setAttribute("aria-label", a.label ?? label);
    dom.dataset["preset"] = a.preset;
    if (config.block !== "island") dom.dataset["nested"] = config.block;
    preview.textContent =
      config.storage === "attr" ? previewText(a.doc) : (a.title ?? a.preview ?? "");
  };
  sync();

  const pos = (): number | null => {
    const p = props.getPos();
    return typeof p === "number" ? p : null;
  };
  const handle: IslandHost = {
    get id() {
      return read().id ?? "";
    },
    config,
    element: host,
    attrs: read,
    get editable() {
      return props.editor.isEditable;
    },
    get selected() {
      return selected;
    },
    onEnter: null,
    reveal: null,
    setDoc(next, options) {
      const p = pos();
      if (p === null) return;
      const view = props.editor.view;
      const current = view.state.doc.nodeAt(p);
      if (!current) return;
      const tr = view.state.tr.setNodeMarkup(p, undefined, { ...current.attrs, doc: next });
      view.dispatch(options?.undoable ? closeHistory(tr) : tr.setMeta("addToHistory", false));
    },
    setReference(patch) {
      const p = pos();
      if (p === null) return;
      const view = props.editor.view;
      const current = view.state.doc.nodeAt(p);
      if (!current) return;
      view.dispatch(
        view.state.tr
          .setNodeMarkup(p, undefined, { ...current.attrs, ...patch })
          .setMeta("addToHistory", false),
      );
    },
    select() {
      const p = pos();
      if (p === null) return;
      const view = props.editor.view;
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, p)));
      view.focus(); // synchronous: a deferred focus loses the next keystroke (docs/internals/nested-editors.md §4)
    },
    focusParent(where) {
      const p = pos();
      if (p === null) return;
      const view = props.editor.view;
      const { doc: d } = view.state;
      const at = where === "before" ? p : p + (d.nodeAt(p)?.nodeSize ?? 1);
      view.dispatch(
        view.state.tr.setSelection(Selection.near(d.resolve(at), where === "before" ? -1 : 1)),
      );
      view.focus();
    },
  };
  const unregister = (): void => void 0;
  // A click on a node-selected (inert) island enters it, as one would expect.
  dom.addEventListener("mousedown", (e) => {
    if (!selected || !handle.editable || !handle.onEnter) return;
    e.preventDefault();
    host.inert = false;
    handle.onEnter("start");
  });
  const held: HTMLElement[] = []; // islands made inert because this one is node-selected
  // Once the person is inside this island the DOM selection lives in its own editor: the others can take clicks again.
  host.addEventListener("focusin", () => {
    for (const el of held.splice(0)) el.inert = false;
  });
  let off = unregister;
  // The view does not exist yet while node views are constructed: register on the next microtask.
  queueMicrotask(() => {
    off = registry.register(handle);
  });
  return {
    dom,
    update(next) {
      if (next.type !== node.type) return false;
      node = next;
      sync();
      registry.touch();
      return true;
    },
    stopEvent: (event) => host.contains(event.target as Node | null),
    ignoreMutation: (m) => host.contains(m.target) || m.target === host,
    // While the island is node-selected its child editor is inert: otherwise the browser follows the DOM selection
    // (which spans the node) into the nested editable and steals focus from the parent (found by e2e).
    selectNode() {
      selected = true;
      dom.dataset["selected"] = "";
      host.inert = true;
      // The DOM selection of a node selection also reaches the start of what FOLLOWS the node: another island there
      // would pull the focus into its editor (so `Esc`, then `Ctrl+Z`, went astray). Later islands wait, inert, until
      // the selection moves on (one more click enters them).
      for (const other of registry.list()) {
        const el = other.element;
        if (el === host || el.inert) continue;
        if (host.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
          el.inert = true;
          held.push(el);
        }
      }
    },
    deselectNode() {
      selected = false;
      delete dom.dataset["selected"];
      host.inert = false;
      for (const el of held.splice(0)) el.inert = false;
    },
    destroy() {
      off();
    },
  } as DomNodeView & { selectNode(): void; deselectNode(): void; destroy(): void };
}
