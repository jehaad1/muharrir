import { Icon, Menu } from "@muharrir/react";
import { useRef, useState } from "react";
import { useDatabaseUI } from "./context.tsx";
import { useNestedMenu } from "./panel.tsx";

/** Props of {@link Choice}. */
export interface ChoiceProps<T extends string> {
  /** What is chosen; with the current option it is the button's accessible name (also the menu's). */
  readonly label: string;
  readonly value: T;
  readonly options: readonly { readonly id: T; readonly label: string }[];
  readonly onChange: (id: T) => void;
  /** Shown while `value` names no option. */
  readonly placeholder?: string;
  readonly disabled?: boolean;
  /** `field` looks like the inputs beside it (dialogs); `quiet` is a plain toolbar button. */
  readonly look?: "field" | "quiet";
  /** Extra class of the button (the calendar header sizes its own). */
  readonly className?: string;
  /** Color token of the current option: the button shows it as a swatch before the text. */
  readonly swatch?: string;
}

/**
 * A choice among named options: a button showing the current one and the editor's own menu (arrows, type-ahead, `Esc`)
 * instead of a browser `<select>`, which ignores the theme, the font and the reading direction of the block.
 * Inside a {@link Panel} the open menu is dismissed on its own: `Esc` or a press beside it leaves the panel open.
 */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder = "",
  disabled = false,
  look = "field",
  className,
  swatch,
}: ChoiceProps<T>): React.JSX.Element {
  const { dir } = useDatabaseUI();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpenState] = useState(false);
  const nested = useNestedMenu();
  // A press on the button while the menu is open dismisses the menu first ("outside"); its click must not reopen it.
  const justClosed = useRef(false);
  const pressedOpen = useRef(false);
  const setOpen = (on: boolean): void => {
    nested(on);
    setOpenState(on);
  };
  const close = (): void => {
    setOpen(false);
    anchor?.focus();
  };
  const current = options.find((o) => o.id === value)?.label;
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className={["muharrir-btn muharrir-db-choice", className].filter(Boolean).join(" ")}
        data-look={look}
        disabled={disabled}
        aria-label={`${label}: ${current ?? placeholder}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerDown={() => {
          pressedOpen.current = justClosed.current;
        }}
        onClick={() => {
          const wasOpen = pressedOpen.current;
          pressedOpen.current = false;
          if (!wasOpen) setOpen(!open);
        }}
      >
        {swatch ? (
          <span className="muharrir-db-choice__swatch" data-color={swatch} aria-hidden="true" />
        ) : null}
        <span className="muharrir-db-choice__value">{current ?? placeholder}</span>
        <Icon name="chevron-down" />
      </button>
      {open ? (
        <Menu
          open
          anchor={anchor}
          dir={dir}
          label={label}
          itemRole="menuitemradio"
          items={options.map((o) => ({ id: o.id, label: o.label, checked: o.id === value }))}
          onSelect={(id) => {
            const picked = options.find((o) => o.id === id);
            close();
            if (picked && picked.id !== value) onChange(picked.id);
          }}
          onDismiss={(reason) => {
            if (reason === "outside") {
              justClosed.current = true;
              setTimeout(() => {
                justClosed.current = false;
              }, 0);
              setOpen(false);
            } else close();
          }}
        />
      ) : null}
    </>
  );
}

/** A labeled {@link Choice} in a dialog: the label above, the button below (its name carries the label). */
export function ChoiceField<T extends string>(props: ChoiceProps<T>): React.JSX.Element {
  return (
    <div className="muharrir-db-field">
      <span aria-hidden="true">{props.label}</span>
      <Choice {...props} />
    </div>
  );
}
