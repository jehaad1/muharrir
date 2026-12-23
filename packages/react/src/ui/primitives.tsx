import {
  type ButtonHTMLAttributes,
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type RefAttributes,
} from "react";
import { Icon, type IconName } from "./icons.tsx";

/** Props of {@link Button}. */
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: "ghost" | "primary" | "outline";
  readonly children?: ReactNode;
}

/**
 * Text button (ghost / primary / outline).
 * @example
 * ```tsx
 * import { Button } from "@muharrir/react";
 *
 * export const Done = () => <Button onClick={() => editor.focus()}>Done</Button>;
 * ```
 */
export const Button: ForwardRefExoticComponent<ButtonProps & RefAttributes<HTMLButtonElement>> =
  forwardRef<HTMLButtonElement, ButtonProps>(function Button(
    { variant = "ghost", className, type = "button", ...rest },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={["muharrir-btn", className].filter(Boolean).join(" ")}
        data-variant={variant}
        {...rest}
      />
    );
  });

/** Props of {@link IconButton}. */
export interface IconButtonProps extends Omit<ButtonProps, "children"> {
  /** A built-in icon (or give a `glyph`). */
  readonly icon?: IconName | undefined;
  /** Your own drawing. */
  readonly glyph?: ReactNode;
  /** Required: icon-only controls need an accessible name (also used as the tooltip). */
  readonly label: string;
  /** Toggle state (`aria-pressed`). */
  readonly pressed?: boolean;
  /** Keyboard hint shown in the tooltip, e.g. "Ctrl+B". */
  readonly shortcut?: string;
  readonly mirror?: boolean;
}

/**
 * Icon-only button with accessible name, toggle state and native tooltip.
 * @example
 * ```tsx
 * import { IconButton } from "@muharrir/react";
 *
 * export const Remove = () => <IconButton icon="trash" label="Delete" onClick={() => save(null)} />;
 * ```
 */
export const IconButton: ForwardRefExoticComponent<
  IconButtonProps & RefAttributes<HTMLButtonElement>
> = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon = "more", glyph, label, pressed, shortcut, mirror, className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={["muharrir-btn", className].filter(Boolean).join(" ")}
      data-variant="ghost"
      data-icon-only=""
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
      {...rest}
    >
      {glyph ?? <Icon name={icon} {...(mirror ? { mirror } : {})} />}
    </button>
  );
});

/** Visual separator between toolbar groups. */
export function Separator(props: HTMLAttributes<HTMLHRElement>): React.JSX.Element {
  return <hr className="muharrir-toolbar-sep" aria-orientation="vertical" {...props} />;
}
