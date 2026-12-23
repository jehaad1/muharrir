/** Overlay portal-host resolution (`docs/internals/geometry.md §3`): never inside a containing block / zoomed subtree. */

const OFFENDING_CONTAIN = /layout|paint|strict|content/;

/** Why an ancestor cannot host overlays (`null` = it can). */
export function offendingReason(style: CSSStyleDeclaration): string | null {
  if (style.transform && style.transform !== "none") return "transform";
  if (style.perspective && style.perspective !== "none") return "perspective";
  if (style.filter && style.filter !== "none") return "filter";
  if (
    style.getPropertyValue("backdrop-filter") &&
    style.getPropertyValue("backdrop-filter") !== "none"
  )
    return "backdrop-filter";
  if (OFFENDING_CONTAIN.test(style.getPropertyValue("contain"))) return "contain";
  const willChange = style.getPropertyValue("will-change");
  if (/transform|perspective|filter/.test(willChange)) return "will-change";
  const containerType = style.getPropertyValue("container-type");
  if (containerType && containerType !== "normal") return "container-type";
  const zoom = Number.parseFloat(style.getPropertyValue("zoom"));
  if (Number.isFinite(zoom) && zoom !== 1) return "zoom";
  return null;
}

/** The first ancestor of `el` that breaks fixed/absolute positioning for descendants, with the reason. */
export function findOffendingAncestor(el: Element): { element: Element; reason: string } | null {
  for (let node: Element | null = el.parentElement; node; node = node.parentElement) {
    const reason = offendingReason(getComputedStyle(node));
    if (reason) return { element: node, reason };
  }
  return null;
}

/** How a host was chosen. */
export type PortalStrategy = "top-layer" | "body" | "root";

/** Resolved overlay host. */
export interface PortalHost {
  readonly element: HTMLElement;
  readonly strategy: PortalStrategy;
  /** Set when overlays were moved out of an offending ancestor (dev warning). */
  readonly offending?: { readonly element: Element; readonly reason: string };
}

/** Options for {@link resolvePortalHost}. */
export interface PortalOptions {
  /** Explicit container (e.g. inside a Shadow DOM host). */
  readonly target?: HTMLElement;
  /** Opt out of the native top layer. */
  readonly topLayer?: boolean;
}

/**
 * Pick where overlays mount: native top layer (`popover="manual"`) when available, else `document.body`,
 * else the editor root — and only the root when no ancestor is a containing block.
 */
export function resolvePortalHost(root: HTMLElement, options: PortalOptions = {}): PortalHost {
  const doc = root.ownerDocument;
  const offending = findOffendingAncestor(root) ?? undefined;
  const make = (strategy: PortalStrategy, parent: ParentNode): PortalHost => {
    const element = doc.createElement("div");
    element.className = "muharrir-root muharrir-portal";
    element.setAttribute("data-muharrir-portal", "");
    element.setAttribute("translate", "no"); // our own (already localized) chrome must not be machine-translated
    if (strategy === "top-layer") {
      element.setAttribute("popover", "manual");
      element.setAttribute("data-muharrir-top-layer", "");
    }
    parent.append(element);
    if (strategy === "top-layer")
      (element as HTMLElement & { showPopover?: () => void }).showPopover?.();
    return { element, strategy, ...(offending ? { offending } : {}) };
  };
  if (options.target) return make("body", options.target);
  // Inside a shadow tree the overlays must live in the same tree, or the adopted stylesheets would not reach them.
  const rootNode = root.getRootNode();
  const shadow = rootNode.nodeType === 11 && "host" in rootNode ? (rootNode as ShadowRoot) : null; // as-ok: a node of type 11 with a host is a ShadowRoot (cross-realm safe)
  const supportsPopover =
    typeof (root as HTMLElement & { showPopover?: unknown }).showPopover === "function";
  // Everything outside an open modal dialog is inert, so overlays beside it could be seen and not used.
  const parent: ParentNode = root.closest("dialog") ?? shadow ?? doc.body;
  if (options.topLayer !== false && supportsPopover) return make("top-layer", parent);
  return make("body", parent);
}

/**
 * The top layer is a stack: a dialog that opened after the overlay host covers it. Called whenever an overlay is about to
 * open; puts the host back on top once per opening of the dialog.
 */
export function raisePortalHost({ element, strategy }: PortalHost): void {
  if (strategy !== "top-layer") return;
  const open = element.closest("dialog")?.open ?? false;
  if (open && !element.hasAttribute("data-raised")) {
    element.hidePopover();
    element.showPopover();
  }
  element.toggleAttribute("data-raised", open);
}

/**
 * Carry the root's host-provided environment (safe-area insets, forced reduced motion) onto the portal host, which is
 * a sibling of the root and would otherwise fall back to the platform defaults.
 */
export function mirrorHostEnvironment(root: HTMLElement, host: HTMLElement): void {
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--muharrir-safe-"))
      host.style.setProperty(name, root.style.getPropertyValue(name));
  }
  const motion = root.getAttribute("data-muharrir-motion");
  if (motion) host.setAttribute("data-muharrir-motion", motion);
  else host.removeAttribute("data-muharrir-motion");
}
