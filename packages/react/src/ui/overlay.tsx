import type { VirtualElement } from "@floating-ui/dom";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorContext } from "../context/editor-context.tsx";
import { activeElementOf, eventPassesThrough } from "../geometry/dom-root.ts";
import { type AnchoredOptions, useAnchored } from "../geometry/use-anchored.ts";

/** Props of {@link Overlay}. */
export interface OverlayProps extends AnchoredOptions {
  readonly anchor: Element | VirtualElement | null;
  readonly open: boolean;
  readonly className: string;
  readonly role?: string;
  readonly label?: string;
  readonly children: ReactNode;
  /** Called on Esc (`"escape"`) or a pointer-down outside the overlay and the editor (`"outside"`), or when its anchor left the document (`"detached"`). */
  readonly onDismiss?: (reason: "escape" | "outside" | "detached") => void;
  /** Direction of the anchored block (logical placements resolve against it). */
  readonly dir?: "ltr" | "rtl";
  /** Focus the first focusable element when opened; restore focus on close. */
  readonly manageFocus?: boolean;
  readonly id?: string;
}

/**
 * Portal + anchored positioning + dismissal. Renders into the resolved portal host (top layer / body), so it is
 * immune to transformed/zoomed/overflow-clipped ancestors. Positioned before first paint (no flash at 0,0).
 */
export function Overlay({
  anchor,
  open,
  className,
  role,
  label,
  children,
  onDismiss,
  dir,
  manageFocus = false,
  id,
  ...anchored
}: OverlayProps): React.JSX.Element | null {
  const ctx = useEditorContext();
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const root = ctx.rootRef.current;
    if (open && root) setHost(ctx.portalHost(root).element);
  }, [open, ctx]);
  const pos = useAnchored(open ? anchor : null, el, anchored);

  // An overlay whose anchor left the document (its block was rebuilt or removed) is hidden; one that can be dismissed is
  // closed, so a menu never stays open invisible while still taking keys.
  useEffect(() => {
    if (open && pos.detached && onDismiss) onDismiss("detached");
  }, [open, pos.detached, onDismiss]);

  useEffect(() => {
    if (!open || !onDismiss) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onDismiss("escape");
      }
    };
    const onDown = (e: PointerEvent): void => {
      // composedPath: inside a shadow tree the target is retargeted to the host.
      if (eventPassesThrough(e, el) || eventPassesThrough(e, ctx.rootRef.current)) return;
      onDismiss("outside");
    };
    // A press inside a foreign iframe never reaches this document; the window just loses focus to the frame.
    const onBlur = (): void => {
      const a = document.activeElement;
      if (a?.tagName === "IFRAME" && !ctx.rootRef.current?.contains(a)) onDismiss("outside"); // not our own embed
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, onDismiss, ctx, el]);

  useEffect(() => {
    if (!open || !manageFocus) return;
    const previous = (el ? activeElementOf(el) : document.activeElement) as HTMLElement | null;
    const first = el?.querySelector<HTMLElement>("input, button, [tabindex]:not([tabindex='-1'])");
    first?.focus();
    return () => previous?.focus?.();
  }, [open, manageFocus, el]);

  if (!open || !host) return null;
  const style: CSSProperties = {
    left: 0,
    top: 0,
    transform: `translate(${pos.x}px, ${pos.y}px)`,
  };
  return createPortal(
    <div
      ref={setEl}
      id={id}
      className={className}
      {...(role ? { role, "aria-label": label } : {})}
      dir={dir ?? ctx.dir}
      style={style}
      data-placement={pos.placement}
      {...(pos.ready ? { "data-ready": "" } : {})}
    >
      {children}
    </div>,
    host,
  );
}
