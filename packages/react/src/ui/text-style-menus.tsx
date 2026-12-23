import { type FormEvent, useEffect, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { useFonts } from "../fonts/fonts.tsx";
import { useActiveState, useEditorState } from "../hooks/use-editor-state.ts";
import { COLOR_TOKENS } from "./color-tokens.ts";
import { backgroundHexOf, lowContrast, textHexOf } from "./contrast.ts";
import { Icon } from "./icons.tsx";
import { Menu, type MenuEntry } from "./menu.tsx";
import { Popover } from "./popover.tsx";
import { Button } from "./primitives.tsx";

/** Size tokens in menu order (smallest first); `""` is the default size. */
const SIZES = ["xs", "sm", "", "lg", "xl", "2xl", "3xl"] as const;
const FAMILIES = ["sans", "serif", "mono"] as const;

const RECENT_KEYS = {
  text: "muharrir:recent-colors",
  highlight: "muharrir:recent-highlights",
} as const;
const RECENT_MAX = 8;
const HEX = /^#[0-9a-f]{6}$/i;

/** The custom colors the person used last (per browser, newest first); storage failures just mean "none". */
function readRecent(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && HEX.test(v)).slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

/** Remember a custom color (EC-MRK-05): moves to the front, keeps the last eight. */
function useRecentColors(key: string): readonly [readonly string[], (hex: string) => void] {
  const [recent, setRecent] = useState<string[]>(() => readRecent(key));
  const remember = (hex: string): void => {
    if (!HEX.test(hex)) return;
    const next = [hex.toLowerCase(), ...recent.filter((c) => c !== hex.toLowerCase())].slice(
      0,
      RECENT_MAX,
    );
    setRecent(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // private mode / quota: the list lives for this session only
    }
  };
  return [recent, remember];
}

interface ValueMenuProps {
  readonly tabIndex?: number;
}

/** Shared trigger: a ghost button that opens `Menu` and returns focus to the editor after a choice. */
function useValueMenu(): {
  open: boolean;
  /** Nothing can be changed (read only): the button stays in the tab order and opens nothing. */
  disabled: boolean;
  setOpen(v: boolean): void;
  button: React.RefObject<HTMLButtonElement | null>;
} {
  const { editor } = useEditorContext();
  const editable = useEditorState(editor, (e) => e.isEditable, Object.is);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return {
    open: open && editable,
    setOpen: (v) => setOpen(v && editable),
    button,
    disabled: !editable,
  };
}

/** Text color: token swatches, "Default", and a native color input for any other hex value. */
export function ColorMenu({ tabIndex }: ValueMenuProps): React.JSX.Element {
  return <ColorPicker kind="text" {...(tabIndex === undefined ? {} : { tabIndex })} />;
}

/**
 * Highlight color: the same swatches on the highlight tints, "Default" removes the highlight, and a custom
 * color that would make the text hard to read is flagged like a text color that is hard to read on the page.
 */
export function HighlightMenu({ tabIndex }: ValueMenuProps): React.JSX.Element {
  return <ColorPicker kind="highlight" {...(tabIndex === undefined ? {} : { tabIndex })} />;
}

function ColorPicker({
  kind,
  tabIndex,
}: ValueMenuProps & { readonly kind: "text" | "highlight" }): React.JSX.Element {
  const { editor, rootRef } = useEditorContext();
  const { textStyle, marks } = useActiveState();
  const { open, setOpen, button, disabled } = useValueMenu();
  const input = useRef<HTMLInputElement>(null);
  const [recent, remember] = useRecentColors(RECENT_KEYS[kind]);
  const t = editor.t;
  const text = kind === "text";
  const current = text
    ? (textStyle.color ?? "default")
    : marks.includes("highlight")
      ? String(editor.tiptap.getAttributes("highlight")["color"] ?? "yellow")
      : "default";
  const label = t.t(text ? "mark.textColor" : "mark.highlightColor");
  // What a custom color has to stand out from: the page behind a text color, the text on a highlight (read when the
  // menu opens, not per render).
  const against =
    open && rootRef.current ? (text ? backgroundHexOf : textHexOf)(rootRef.current) : null;
  const tint = (c: string): string => `var(--muharrir-${c}-${text ? "fg" : "bg"})`;
  const items: MenuEntry[] = [
    {
      kind: "swatches",
      id: "g-color",
      label,
      swatches: COLOR_TOKENS.map((c) => ({
        id: c,
        label: t.tx(`color.${c}`),
        css: c === "default" ? "transparent" : tint(c),
        checked: c === current,
      })),
    },
    ...(recent.length > 0
      ? [
          {
            kind: "swatches" as const,
            id: "g-recent",
            label: t.t("style.recent"),
            swatches: recent.map((hex) => {
              const warn = against !== null && lowContrast(hex, against);
              return {
                id: hex,
                label: warn
                  ? t.t(text ? "style.lowContrast" : "style.lowContrastText", { color: hex })
                  : hex,
                css: hex,
                checked: hex === current.toLowerCase(),
                ...(warn ? { warn } : {}),
              };
            }),
          },
        ]
      : []),
    { kind: "separator", id: "s-custom" },
    { id: "custom", label: t.t("style.custom"), checked: current.startsWith("#") },
  ];
  const apply = (value: string): void => {
    setOpen(false);
    if (value === "default")
      text ? editor.commands.unsetTextColor() : editor.commands.unsetHighlight();
    else {
      if (text) editor.commands.setTextColor({ color: value });
      else editor.commands.setHighlight({ color: value });
      remember(value);
    }
    editor.focus();
  };
  // The native picker fires `input` while the person drags and `change` once they commit: one undo step, one recent.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const commit = (): void => apply(el.value);
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  });
  const select = (id: string): void => {
    setOpen(false);
    if (id === "custom")
      input.current?.click(); // the native picker; its `change` applies the value
    else apply(id);
  };
  const bar =
    current === "default" ? (text ? "var(--muharrir-fg)" : "transparent") : swatchOf(current, text);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="muharrir-btn"
        data-icon-only=""
        data-variant="ghost"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-disabled={disabled}
        aria-expanded={open}
        {...(tabIndex === undefined ? {} : { tabIndex })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        <span className="muharrir-color-button">
          <Icon name={text ? "text-color" : "highlight"} />
          <span className="muharrir-color-bar" style={{ background: bar }} />
        </span>
      </button>
      <input
        ref={input}
        type="color"
        className="muharrir-sr-only"
        tabIndex={-1}
        aria-hidden="true"
        defaultValue={text ? "#c52b30" : "#ffe066"}
      />
      <Menu
        open={open}
        anchor={button.current}
        items={items}
        onSelect={select}
        onDismiss={() => {
          setOpen(false);
          button.current?.focus();
        }}
        placement="bottom-start"
        label={label}
      />
    </>
  );
}

/** A swatch background for a token or hex value. */
function swatchOf(value: string, text = true): string {
  return value.startsWith("#") ? value : `var(--muharrir-${value}-${text ? "fg" : "bg"})`;
}

/** Font size: the scale tokens plus "Default"; a custom pixel size set elsewhere shows as is. */
export function FontSizeMenu({ tabIndex }: ValueMenuProps): React.JSX.Element {
  const { editor } = useEditorContext();
  const { textStyle } = useActiveState();
  const { open, setOpen, button, disabled } = useValueMenu();
  const t = editor.t;
  const current = textStyle.size ?? "";
  const nameOf = (size: string): string =>
    size === "" ? t.t("style.default") : t.tx(`size.${size}`);
  const custom = current !== "" && !SIZES.includes(current as (typeof SIZES)[number]); // as-ok: membership test
  const [sizeOpen, setSizeOpen] = useState(false);
  const range = useRef({ from: 0, to: 0 });
  const items: MenuEntry[] = [
    ...SIZES.map((size) => ({
      id: size || "default",
      label: nameOf(size),
      checked: size === current,
    })),
    ...(custom ? [{ id: "current", label: current, checked: true }] : []),
    { kind: "separator", id: "s-size" },
    { id: "custom-size", label: t.t("style.customSize") },
  ];
  const select = (id: string): void => {
    setOpen(false);
    if (id === "custom-size") {
      const { from, to } = editor.selection.get();
      range.current = { from, to }; // focus leaves the editor while the field is used
      setSizeOpen(true);
      return;
    }
    if (id === "default") editor.commands.unsetFontSize();
    else if (id !== "current") editor.commands.setFontSize({ size: id });
    editor.focus();
  };
  const applyCustom = (px: number): boolean => {
    const size = `${px}px`;
    if (!editor.can().setFontSize({ size })) return false;
    const { from, to } = range.current;
    editor.selection.set(from, to);
    editor.focus();
    editor.commands.setFontSize({ size });
    setSizeOpen(false);
    return true;
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="muharrir-btn"
        data-variant="ghost"
        aria-label={t.t("mark.fontSize")}
        title={t.t("mark.fontSize")}
        aria-haspopup="menu"
        aria-disabled={disabled}
        aria-expanded={open}
        {...(tabIndex === undefined ? {} : { tabIndex })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        <Icon name="font-size" />
        <Icon name="chevron-down" />
      </button>
      <Menu
        open={open}
        anchor={button.current}
        items={items}
        onSelect={select}
        onDismiss={() => {
          setOpen(false);
          button.current?.focus();
        }}
        placement="bottom-start"
        label={t.t("mark.fontSize")}
      />
      <CustomSize
        open={sizeOpen}
        anchor={button.current}
        initial={custom ? Number.parseFloat(current) : null}
        onApply={applyCustom}
        onClose={() => {
          setSizeOpen(false);
          editor.focus();
        }}
      />
    </>
  );
}

/** A pixel-size field in a small popover (the sizes between the scale tokens); the editor decides what is valid. */
function CustomSize({
  open,
  anchor,
  initial,
  onApply,
  onClose,
}: {
  readonly open: boolean;
  readonly anchor: Element | null;
  readonly initial: number | null;
  readonly onApply: (px: number) => boolean;
  readonly onClose: () => void;
}): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const t = editor.t;
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (open) {
      setValue(initial === null ? "" : String(initial));
      setInvalid(false);
    }
  }, [open, initial]);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const px = Number(value.replace(",", "."));
    if (!Number.isFinite(px) || px <= 0 || !onApply(px)) setInvalid(true);
  };
  return (
    <Popover
      open={open}
      anchor={anchor}
      onDismiss={onClose}
      placement="bottom-start"
      label={t.t("style.customSize")}
    >
      <form className="muharrir-field" onSubmit={submit} noValidate>
        <div className="muharrir-row">
          <input
            className="muharrir-input"
            type="text"
            inputMode="decimal"
            dir="ltr"
            autoComplete="off"
            aria-label={t.t("style.customSizeLabel")}
            aria-invalid={invalid}
            aria-describedby={invalid ? "muharrir-size-error" : undefined}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setInvalid(false);
            }}
          />
          <Button type="submit" variant="primary">
            {t.t("common.confirm")}
          </Button>
        </div>
        {invalid ? (
          <div id="muharrir-size-error" className="muharrir-field-error" role="alert">
            {t.t("style.customSizeInvalid")}
          </div>
        ) : null}
      </form>
    </Popover>
  );
}

/** Font family: `sans`, `serif`, `mono` and host ids (`families`), plus "Default". */
export function FontFamilyMenu({
  tabIndex,
  families = FAMILIES,
}: ValueMenuProps & { readonly families?: readonly string[] }): React.JSX.Element {
  const { editor } = useEditorContext();
  const { textStyle } = useActiveState();
  const { open, setOpen, button, disabled } = useValueMenu();
  const fonts = useFonts();
  const t = editor.t;
  const current = textStyle.family ?? "";
  const nameOf = (id: string): string =>
    fonts?.[id]?.label ?? (t.has(`font.${id}`) ? t.tx(`font.${id}`) : id);
  // Host fonts (`<Editor fonts>`) join the built-in families.
  const all = [...families, ...Object.keys(fonts ?? {}).filter((id) => !families.includes(id))];
  const items: MenuEntry[] = [
    { id: "default", label: t.t("style.default"), checked: current === "" },
    ...all.map((id) => ({ id, label: nameOf(id), checked: id === current })),
  ];
  const select = (id: string): void => {
    setOpen(false);
    if (id === "default") editor.commands.unsetFontFamily();
    else editor.commands.setFontFamily({ family: id });
    editor.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="muharrir-btn"
        data-variant="ghost"
        aria-haspopup="menu"
        aria-disabled={disabled}
        aria-expanded={open}
        aria-label={t.t("mark.fontFamily")}
        {...(tabIndex === undefined ? {} : { tabIndex })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        <span data-font={current || undefined}>
          {current ? nameOf(current) : t.t("style.default")}
        </span>
        <Icon name="chevron-down" />
      </button>
      <Menu
        open={open}
        anchor={button.current}
        items={items}
        onSelect={select}
        onDismiss={() => {
          setOpen(false);
          button.current?.focus();
        }}
        placement="bottom-start"
        label={t.t("mark.fontFamily")}
      />
    </>
  );
}
