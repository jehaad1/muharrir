import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDialogBehavior } from "./dialog-behavior.ts";

/** Props of {@link Modal}. */
export interface ModalProps {
  readonly open: boolean;
  readonly label: string;
  readonly onClose: () => void;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * A modal dialog in the overlay host: backdrop click and `Esc` close it, `Tab` stays inside, focus moves in and is
 * restored to where it was (the editor keeps its selection while unfocused).
 * @example
 * ```tsx
 * import { Modal } from "@muharrir/react";
 *
 * export const Confirm = (props: { onClose: () => void }) => (
 *   <Modal open label="Delete page" onClose={props.onClose}>
 *     <p>Delete this page?</p>
 *   </Modal>
 * );
 * ```
 */
export function Modal({
  open,
  label,
  onClose,
  className,
  children,
}: ModalProps): React.JSX.Element | null {
  const { host, setBox, onKeyDown, dir } = useDialogBehavior(open, onClose);
  if (!open || !host) return null;
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only dismisses on pointer; keyboard dismissal is Esc on the dialog
    <div
      className="muharrir-modal-backdrop"
      dir={dir}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={setBox}
        className={["muharrir-modal", className].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>,
    host,
  );
}
