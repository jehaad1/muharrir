import type { ProseNode } from "../../kernel/index.ts";

/** The slice of a TipTap node-view renderer's props the toggle needs. */
export interface ToggleViewProps {
  readonly node: ProseNode;
  readonly editor: {
    readonly options: { readonly element?: HTMLElement | null };
    readonly commands: { toggleOpen(pos?: number): boolean };
  };
  getPos(): number | undefined;
  readonly decorations: readonly { readonly type: { readonly attrs?: Record<string, unknown> } }[];
}

/** The node view PM expects. */
export interface DomNodeView {
  readonly dom: HTMLElement;
  readonly contentDOM?: HTMLElement;
  update?(node: ProseNode, decorations: ToggleViewProps["decorations"]): boolean;
  ignoreMutation?(mutation: { readonly target: Node; readonly type: string }): boolean;
  stopEvent?(event: Event): boolean;
}

/** The document the view lives in (the engine view does not exist yet while node views are constructed). */
export function ownerDocument(editor: ToggleViewProps["editor"]): Document {
  return editor.options.element?.ownerDocument ?? globalThis.document;
}

const isOpen = (decorations: ToggleViewProps["decorations"]): boolean =>
  decorations.some((d) => d.type.attrs?.["data-open"] !== undefined);

/**
 * Editing view of a toggle: a chevron button plus the summary/body children. The chevron toggles the per-viewer
 * open state (a decoration, `data-open`); text clicks edit. Static exports use `<details>` instead.
 */
export function toggleView(props: ToggleViewProps, label: (open: boolean) => string): DomNodeView {
  const doc = ownerDocument(props.editor);
  const dom = doc.createElement("div");
  dom.className = "muharrir-toggle";
  const chevron = doc.createElement("button");
  chevron.type = "button";
  chevron.className = "muharrir-toggle__chevron";
  chevron.contentEditable = "false";
  chevron.tabIndex = -1;
  const body = doc.createElement("div");
  body.className = "muharrir-toggle__body";
  dom.append(chevron, body);
  const sync = (node: ProseNode, decorations: ToggleViewProps["decorations"]): void => {
    const level = node.attrs["level"];
    if (level) dom.dataset["level"] = String(level);
    else delete dom.dataset["level"];
    const open = isOpen(decorations);
    chevron.setAttribute("aria-expanded", String(open));
    chevron.setAttribute("aria-label", label(open));
  };
  sync(props.node, props.decorations);
  // Keep the selection in the text while the chevron is used.
  chevron.addEventListener("mousedown", (e) => e.preventDefault());
  chevron.addEventListener("click", () => {
    const pos = props.getPos();
    if (typeof pos === "number") props.editor.commands.toggleOpen(pos + 1);
  });
  return {
    dom,
    contentDOM: body,
    update(node, decorations) {
      if (node.type !== props.node.type) return false;
      sync(node, decorations);
      return true;
    },
    ignoreMutation: (m) => !body.contains(m.target) && m.type !== "selection",
    stopEvent: (event) => event.target === chevron,
  };
}

/** Plain block view (`div.className`) used for the summary and body children. */
export function plainView(
  props: ToggleViewProps,
  className: string,
  placeholder?: string,
): DomNodeView {
  const dom = ownerDocument(props.editor).createElement("div");
  dom.className = className;
  // Shown by CSS while the block is empty (a toggle's title says what it is for; it has no other label).
  if (placeholder) dom.dataset["placeholder"] = placeholder;
  return { dom, contentDOM: dom };
}
