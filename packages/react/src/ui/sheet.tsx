import { type ReactNode, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorContext } from "../context/editor-context.tsx";
import { blockSizeOf } from "../geometry/viewport.ts";
import { useDialogBehavior } from "./dialog-behavior.ts";
import { IconButton } from "./primitives.tsx";

/** Props of {@link Sheet}. */
export interface SheetProps {
  readonly open: boolean;
  readonly label: string;
  readonly onClose: () => void;
  readonly className?: string;
  readonly children: ReactNode;
}

/** A downward drag longer than this fraction of the panel, or faster than {@link FLING}, closes the sheet. */
const CLOSE_FRACTION = 0.3;
/** Pixels per millisecond, and how far a fling must go: a twitch of the finger is quick too. */
const FLING = 0.6;
const FLING_MIN = 40;

/**
 * A bottom sheet (`docs/internals/design-system.md`): the touch form of a menu or dialog. Docked to the bottom edge of the viewport, at most
 * 85 % of its height, dismissed by `Esc`, the close button, a tap on the backdrop or a swipe down on the handle (with a
 * fling threshold, snapping back otherwise). Same focus behavior as {@link Modal}: focus moves in and returns.
 *
 * @example
 * <Sheet open={open} label="Insert" onClose={() => setOpen(false)}><Menu … /></Sheet>
 * @since 1.0.0
 */
export function Sheet({
  open,
  label,
  onClose,
  className,
  children,
}: SheetProps): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const { host, setBox, onKeyDown, dir } = useDialogBehavior(open, onClose, {
    focusFirst: true,
  });
  const [drag, setDrag] = useState(0);
  const gesture = useRef<{ y: number; at: number; height: number; id: number } | null>(null);
  if (!open || !host) return null;

  const end = (clientY: number): void => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const dy = Math.max(0, clientY - g.y);
    const speed = dy / Math.max(1, performance.now() - g.at);
    if (dy > g.height * CLOSE_FRACTION || (dy > FLING_MIN && speed > FLING)) {
      setDrag(0);
      onClose();
    } else setDrag(0);
  };

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only dismisses on pointer; keyboard dismissal is Esc on the dialog
    <div
      className="muharrir-sheet-backdrop"
      dir={dir}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={setBox}
        className={["muharrir-sheet", className].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-dragging={drag > 0 ? "" : undefined}
        style={drag > 0 ? { translate: `0 ${drag}px` } : undefined}
        onKeyDown={onKeyDown}
      >
        {/* The handle is a touch affordance only; keyboard and assistive technology use Esc and the close button. */}
        <div
          className="muharrir-sheet__grab"
          aria-hidden="true"
          onPointerDown={(e) => {
            const panel = e.currentTarget.parentElement;
            e.currentTarget.setPointerCapture(e.pointerId);
            gesture.current = {
              y: e.clientY,
              at: performance.now(),
              height: blockSizeOf(panel),
              id: e.pointerId,
            };
          }}
          onPointerMove={(e) => {
            const g = gesture.current;
            if (g?.id === e.pointerId) setDrag(Math.max(0, e.clientY - g.y));
          }}
          onPointerUp={(e) => end(e.clientY)}
          onPointerCancel={() => {
            gesture.current = null;
            setDrag(0);
          }}
        />
        <div className="muharrir-sheet__bar">
          <IconButton
            icon="x"
            label={editor.t.t("common.close")}
            onClick={onClose}
            className="muharrir-sheet__close"
          />
        </div>
        <div className="muharrir-sheet__body">{children}</div>
      </div>
    </div>,
    host,
  );
}
