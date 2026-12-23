import { type MouseEvent, useRef } from "react";
import { activeElementOf } from "../geometry/dom-root.ts";

/** Mouse handlers of the editor's root. */
export interface PressFocus {
  readonly onMouseDown: (e: MouseEvent<HTMLDivElement>) => void;
  readonly onClickCapture: (e: MouseEvent<HTMLDivElement>) => void;
}

/**
 * Safari leaves the focus on the page when a button is clicked; every other browser gives it to the button. A panel
 * then never hears its own `Esc` (the find bar after "Replace all") and a dialog has no opener to return to, so a
 * clicked button gets the focus here too, before its `onClick` runs. Buttons that keep the caret in the text prevent
 * the press's default and are left alone. Overlays are covered: React's events pass through portals.
 */
export function usePressFocus(host: Partial<PressFocus>): PressFocus {
  const pressed = useRef<HTMLButtonElement | null>(null);
  return {
    onMouseDown: (e) => {
      host.onMouseDown?.(e);
      const button = e.target instanceof Element ? e.target.closest("button") : null;
      pressed.current = e.defaultPrevented ? null : button;
    },
    onClickCapture: (e) => {
      const button = pressed.current;
      pressed.current = null;
      if (button?.isConnected && e.target instanceof Node && button.contains(e.target)) {
        const active = activeElementOf(button);
        // Something else took the focus on purpose, or the button has it already.
        if (!active || (active !== button && active.contains(button)))
          button.focus({ preventScroll: true });
      }
      host.onClickCapture?.(e);
    },
  };
}
