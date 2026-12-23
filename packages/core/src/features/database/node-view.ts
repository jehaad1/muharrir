import { NodeSelection, type ProseNode, Selection } from "../../kernel/index.ts";
import type { IslandViewProps } from "../island/node-view.ts";
import { type DomNodeView, ownerDocument } from "../toggle/node-view.ts";
import type { DatabaseHost, DatabaseRefAttrs, DatabaseRegistry } from "./registry.ts";

const attrsOf = (node: ProseNode): DatabaseRefAttrs => ({
  id: typeof node.attrs["id"] === "string" ? node.attrs["id"] : null,
  databaseId: typeof node.attrs["databaseId"] === "string" ? node.attrs["databaseId"] : null,
  viewId: typeof node.attrs["viewId"] === "string" ? node.attrs["viewId"] : null,
  height: typeof node.attrs["height"] === "number" ? node.attrs["height"] : null,
  showTitle: typeof node.attrs["showTitle"] === "boolean" ? node.attrs["showTitle"] : null,
});

/**
 * Editing view of a database block (docs/internals/database.md §6): a frame whose `contenteditable=false` host is filled by the UI layer
 * (`<DatabaseBlocks>`). Events and DOM changes inside the host belong to the database only (`stopEvent`,
 * `ignoreMutation`); the page sees a `NodeSelection` when the frame itself is selected. Until the UI mounts, a text
 * placeholder keeps the block visible.
 */
export function databaseView(
  props: IslandViewProps,
  registry: DatabaseRegistry,
  label: string,
): DomNodeView {
  const doc = ownerDocument(props.editor);
  const dom = doc.createElement("section");
  dom.className = "muharrir-database";
  dom.setAttribute("role", "group");
  dom.setAttribute("aria-label", label);
  const host = doc.createElement("div");
  host.className = "muharrir-database__host";
  host.contentEditable = "false";
  const placeholder = doc.createElement("div");
  placeholder.className = "muharrir-database__placeholder";
  placeholder.textContent = label;
  host.append(placeholder);
  dom.append(host);
  let node = props.node;
  let selected = false;
  const sync = (): void => {
    const a = attrsOf(node);
    if (a.databaseId) dom.dataset["databaseId"] = a.databaseId;
    else delete dom.dataset["databaseId"];
    if (a.viewId) dom.dataset["viewId"] = a.viewId;
    else delete dom.dataset["viewId"];
    if (a.height) dom.style.setProperty("--muharrir-database-height", `${a.height}px`);
    else dom.style.removeProperty("--muharrir-database-height");
  };
  sync();

  const pos = (): number | null => {
    const p = props.getPos();
    return typeof p === "number" ? p : null;
  };
  const handle: DatabaseHost = {
    get id() {
      return attrsOf(node).id ?? "";
    },
    element: host,
    attrs: () => attrsOf(node),
    get editable() {
      return props.editor.isEditable;
    },
    get selected() {
      return selected;
    },
    onEnter: null,
    setAttrs(patch) {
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
    remove() {
      const p = pos();
      if (p === null || !props.editor.isEditable) return;
      const view = props.editor.view;
      const current = view.state.doc.nodeAt(p);
      if (current) view.dispatch(view.state.tr.delete(p, p + current.nodeSize));
      view.focus();
    },
  };
  // Enter on a node-selected block / a click on its frame enters the grid.
  dom.addEventListener("mousedown", (e) => {
    if (!selected || !handle.editable || !handle.onEnter) return;
    if (e.target !== dom && e.target !== host) return;
    e.preventDefault();
    host.inert = false;
    handle.onEnter();
  });
  let off = (): void => void 0;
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
    ignoreMutation: (m) => host.contains(m.target) || m.target === host || m.target === dom,
    // While the block is node-selected its content is inert: otherwise the browser follows the DOM selection (which
    // spans the node) into the grid and steals focus from the page (same trap as islands).
    selectNode() {
      selected = true;
      dom.dataset["selected"] = "";
      host.inert = true;
    },
    deselectNode() {
      selected = false;
      delete dom.dataset["selected"];
      host.inert = false;
    },
    destroy() {
      off();
    },
  } as DomNodeView & { selectNode(): void; deselectNode(): void; destroy(): void };
}
