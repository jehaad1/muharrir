import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { activeElementOf } from "../geometry/dom-root.ts";

/** What {@link useDialogBehavior} hands to a dialog-like surface (modal, sheet). */
export interface DialogBehavior {
  /** The overlay host to portal into (`null` until it resolved: render nothing). */
  readonly host: HTMLElement | null;
  /** Ref callback of the dialog panel (the focus trap works inside it). */
  readonly setBox: (el: HTMLDivElement | null) => void;
  /** `onKeyDown` of the panel: `Esc` closes, `Tab` stays inside. */
  readonly onKeyDown: (e: KeyboardEvent) => void;
  readonly dir: "ltr" | "rtl";
}

/**
 * Shared behavior of dialog surfaces: the overlay host, focus restored to where it was before opening (read while
 * the dialog is NOT in the DOM yet — once its input autofocuses it would be itself), `Esc` to close and a `Tab` trap.
 */
export function useDialogBehavior(
  open: boolean,
  onClose: () => void,
  options: { readonly focusFirst?: boolean } = {},
): DialogBehavior {
  const { rootRef, portalHost, dir } = useEditorContext();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (open && root) setHost(portalHost(root).element);
  }, [open, rootRef, portalHost]);
  const returnTo = useRef<HTMLElement | null>(null);
  if (!open) returnTo.current = null;
  else if (returnTo.current === null && rootRef.current)
    returnTo.current = activeElementOf(rootRef.current) as HTMLElement | null;
  useEffect(() => {
    if (!open) return;
    const previous = returnTo.current;
    return () => previous?.focus?.();
  }, [open]);
  // Surfaces without an autofocused field of their own move focus to the first control once the panel exists.
  useEffect(() => {
    if (!options.focusFirst || !box) return;
    if (activeElementOf(box) !== null && box.contains(activeElementOf(box))) return;
    box
      .querySelector<HTMLElement>("input, button, [href], [tabindex]:not([tabindex='-1'])")
      ?.focus();
  }, [options.focusFirst, box]);
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !box) return;
    const focusable = [
      ...box.querySelectorAll<HTMLElement>(
        "input, button, [href], [tabindex]:not([tabindex='-1'])",
      ),
    ].filter((el) => !el.hasAttribute("disabled"));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    const active = activeElementOf(box);
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return { host, setBox, onKeyDown, dir };
}
