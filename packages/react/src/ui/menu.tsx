import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { Icon } from "./icons.tsx";
import { Overlay, type OverlayProps } from "./overlay.tsx";

/** One selectable menu entry. */
export interface MenuItemSpec {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  /** Keys that do the same thing (a shortcut), shown at the end of the item, always left to right. */
  readonly hint?: string;
  /**
   * Entries one level down: choosing the item shows them in its place (with a way back) instead of calling `onSelect`.
   *
   * @since 1.0.0
   */
  readonly children?: readonly MenuEntry[];
}

/** A non-interactive section heading. */
export interface MenuHeading {
  readonly kind: "heading";
  readonly id: string;
  readonly label: string;
}
/** A separator line. */
export interface MenuSeparator {
  readonly kind: "separator";
  readonly id: string;
}
/** A row of round color swatches (each is a selectable item). */
export interface MenuSwatches {
  readonly kind: "swatches";
  readonly id: string;
  readonly label: string;
  readonly swatches: readonly {
    readonly id: string;
    readonly label: string;
    readonly css: string;
    readonly checked?: boolean;
    /** Shown with a warning ring (e.g. low contrast); say why in `label`. */
    readonly warn?: boolean;
  }[];
}
/** Anything a menu can contain. */
export type MenuEntry = MenuItemSpec | MenuHeading | MenuSeparator | MenuSwatches;

/** Props of {@link Menu}. */
export interface MenuProps
  extends Omit<OverlayProps, "className" | "role" | "children" | "manageFocus"> {
  readonly items: readonly MenuEntry[];
  readonly onSelect: (id: string) => void;
  /** `menuitem` for plain actions (default `menuitemradio`, which suits choices that carry a checked state). */
  readonly itemRole?: "menuitem" | "menuitemradio";
  /** Added next to `muharrir-menu`. */
  readonly className?: string;
}

interface Focusable {
  readonly id: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly checked: boolean;
  readonly deeper?: boolean;
}

/** The row that leads back from a level down. */
const BACK = "menu-back";

function focusables(entries: readonly MenuEntry[]): Focusable[] {
  const out: Focusable[] = [];
  for (const entry of entries) {
    if (!("kind" in entry))
      out.push({
        id: entry.id,
        label: entry.label,
        disabled: entry.disabled ?? false,
        checked: entry.checked ?? false,
        deeper: entry.children !== undefined,
      });
    else if (entry.kind === "swatches")
      for (const s of entry.swatches)
        out.push({ id: s.id, label: s.label, disabled: false, checked: s.checked ?? false });
  }
  return out;
}

/**
 * Accessible menu (`role=menu`): ArrowUp/Down/Home/End, type-ahead, Enter/Space to select, Esc to dismiss.
 * An item with `children` leads one level down (Enter or the arrow toward the inline end; Esc or the other arrow, back).
 * Supports section headings, separators and swatch rows. Uses roving highlight on a focusable container.
 * @example
 * ```tsx
 * import { Menu } from "@muharrir/react";
 * import { useState } from "react";
 *
 * export function Sort() {
 *   const [button, setButton] = useState<HTMLButtonElement | null>(null);
 *   const [open, setOpen] = useState(false);
 *   return (
 *     <>
 *       <button type="button" ref={setButton} onClick={() => setOpen(true)}>Sort</button>
 *       <Menu
 *         open={open}
 *         anchor={button}
 *         label="Sort"
 *         items={[{ id: "name", label: "Name" }, { id: "date", label: "Date" }]}
 *         onSelect={(id) => save(id)}
 *         onDismiss={() => setOpen(false)}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
export function Menu({
  items,
  onSelect,
  itemRole = "menuitemradio",
  className,
  ...overlay
}: MenuProps): React.JSX.Element | null {
  const ctx = useEditorContext();
  /** The item whose children are shown, if any. */
  const [inside, setInside] = useState<string | null>(null);
  const parent = items.find(
    (i): i is MenuItemSpec => !("kind" in i) && i.id === inside && i.children !== undefined,
  );
  const shown = parent?.children ?? items;
  const flat = useMemo(
    () => [
      ...(shown === items ? [] : [{ id: BACK, label: "", disabled: false, checked: false }]),
      ...focusables(shown),
    ],
    [items, shown],
  );
  const [active, setActive] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const flatRef = useRef(flat);
  flatRef.current = flat;
  const openId = parent?.id;
  const cameFrom = useRef<string | null>(null);
  // Where the keys start: at the current choice (else the first), and, coming back, at the row that led down.
  useEffect(() => {
    if (!overlay.open) setInside(null);
    else
      setActive(
        Math.max(
          openId ? 1 : 0,
          flatRef.current.findIndex((i) => (openId ? i.checked : i.id === cameFrom.current)),
          openId ? 0 : flatRef.current.findIndex((i) => i.checked),
        ),
      );
  }, [overlay.open, openId]);
  // The container exists only once the overlay is portalled; focus it then (not before).
  useEffect(() => container?.focus(), [container]);

  const back = (): void => {
    cameFrom.current = inside;
    setInside(null);
  };
  const choose = (item: Focusable | undefined): void => {
    if (!item || item.disabled) return;
    if (item.id === BACK) back();
    else if (item.deeper) setInside(item.id);
    else onSelect(item.id);
  };
  const enabled = (i: number): boolean => !flat[i]?.disabled;
  const move = (from: number, dir: 1 | -1): number => {
    for (let n = 1; n <= flat.length; n++) {
      const i = (from + dir * n + flat.length * n) % flat.length;
      if (enabled(i)) return i;
    }
    return from;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "ArrowDown") setActive((a) => move(a, 1));
    else if (e.key === "ArrowUp") setActive((a) => move(a, -1));
    else if (e.key === "Home") setActive(flat.findIndex((_, i) => enabled(i)));
    else if (e.key === "End")
      setActive(
        flat.length - 1 - [...flat].reverse().findIndex((_, i) => enabled(flat.length - 1 - i)),
      );
    else if (e.key === "Enter" || e.key === " ") choose(flat[active]);
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
      if ((e.key === "ArrowRight") !== rtl) {
        if (flat[active]?.deeper) choose(flat[active]);
      } else if (parent) back();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const now = Date.now();
      typed.current = {
        text:
          now - typed.current.at > 700
            ? e.key.toLowerCase()
            : typed.current.text + e.key.toLowerCase(),
        at: now,
      };
      const hit = flat.findIndex(
        (i) => !i.disabled && i.label.toLowerCase().startsWith(typed.current.text),
      );
      if (hit >= 0) setActive(hit);
    } else return;
    e.preventDefault();
  };

  const index = new Map(flat.map((f, i) => [f.id, i]));
  const activeId = flat[active]?.id;
  const { onDismiss } = overlay;
  const label = parent?.label ?? overlay.label;
  return (
    <Overlay
      {...overlay}
      className={className ? `muharrir-menu ${className}` : "muharrir-menu"}
      {...(onDismiss
        ? {
            onDismiss: (reason) => (reason === "escape" && parent ? back() : onDismiss(reason)),
          }
        : {})}
    >
      <div
        ref={setContainer}
        role="menu"
        {...(label ? { "aria-label": label } : {})}
        // 0, not -1: a long menu scrolls, and a scrollable region must be reachable from the keyboard (axe).
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-activedescendant={activeId ? `muharrir-menu-${activeId}` : undefined}
        style={{ outline: "none" }}
      >
        {parent ? (
          <button
            id={`muharrir-menu-${BACK}`}
            type="button"
            tabIndex={-1}
            role="menuitem"
            aria-label={`${ctx.editor.t.t("menu.back")}, ${parent.label}`}
            className="muharrir-menu-item muharrir-menu-back"
            data-highlighted={active === 0}
            onMouseMove={() => setActive(0)}
            onClick={back}
          >
            <Icon name="chevron-left" mirror />
            <span className="muharrir-menu-label">{parent.label}</span>
          </button>
        ) : null}
        {shown.map((entry) => {
          if ("kind" in entry) {
            if (entry.kind === "heading") {
              return (
                <div key={entry.id} className="muharrir-menu-heading" role="presentation">
                  {entry.label}
                </div>
              );
            }
            if (entry.kind === "separator")
              return <hr key={entry.id} className="muharrir-menu-separator" />;
            return (
              <fieldset key={entry.id} className="muharrir-menu-swatches">
                <legend className="muharrir-menu-heading">{entry.label}</legend>
                <div className="muharrir-menu-swatch-row">
                  {entry.swatches.map((s) => (
                    <button
                      key={s.id}
                      id={`muharrir-menu-${s.id}`}
                      type="button"
                      tabIndex={-1}
                      role="menuitemradio"
                      aria-checked={s.checked ?? false}
                      aria-label={s.label}
                      title={s.label}
                      className="muharrir-swatch"
                      data-highlighted={index.get(s.id) === active}
                      data-warn={s.warn ? "" : undefined}
                      style={{ background: s.css }}
                      onMouseMove={() => setActive(index.get(s.id) ?? 0)}
                      onClick={() => onSelect(s.id)}
                    />
                  ))}
                </div>
              </fieldset>
            );
          }
          const i = index.get(entry.id) ?? 0;
          const deeper = entry.children !== undefined;
          const role = deeper ? "menuitem" : itemRole;
          return (
            <button
              key={entry.id}
              id={`muharrir-menu-${entry.id}`}
              type="button"
              tabIndex={-1}
              role={role}
              {...(role === "menuitemradio" ? { "aria-checked": entry.checked ?? false } : {})}
              aria-haspopup={deeper ? "menu" : undefined}
              aria-disabled={entry.disabled || undefined}
              className="muharrir-menu-item"
              data-highlighted={i === active}
              onMouseMove={() => setActive(i)}
              onClick={() => choose(flat[i])}
            >
              {entry.icon}
              <span className="muharrir-menu-label">{entry.label}</span>
              {/* Keys read left to right in every language (⌘D, never D⌘). */}
              {entry.hint ? (
                <span className="muharrir-menu-hint" dir="ltr">
                  {entry.hint}
                </span>
              ) : null}
              {entry.checked ? <Icon name="check" /> : null}
              {deeper ? <Icon name="chevron-right" mirror /> : null}
            </button>
          );
        })}
      </div>
    </Overlay>
  );
}
