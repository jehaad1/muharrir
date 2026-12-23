import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { useEditorContext } from "../context/editor-context.tsx";
import { activeElementOf } from "../geometry/dom-root.ts";
import { useToolbarFit } from "../geometry/toolbar-fit.ts";
import { useActiveState, useEditorState } from "../hooks/use-editor-state.ts";
import {
  ColorMenuGate,
  FontFamilyMenuGate,
  FontSizeMenuGate,
  HighlightMenuGate,
} from "../lazy/gates.tsx";
import { HeadingMenu } from "./heading-menu.tsx";
import { Icon } from "./icons.tsx";
import { Menu, type MenuItemSpec } from "./menu.tsx";
import { IconButton, Separator } from "./primitives.tsx";
import { formatShortcut } from "./shortcut.ts";
import {
  controlOf,
  defaultToolbar,
  isMenuId,
  isOffered,
  menuFeature,
  type ToolbarCustomItem,
  type ToolbarMenuId,
  type ToolbarToken,
} from "./toolbar-items.ts";

type Token = ToolbarToken | ToolbarCustomItem;
type Plain = Exclude<Token, "|" | ToolbarMenuId>;
const isMenu = (token: Token): token is ToolbarMenuId =>
  typeof token === "string" && token !== "|" && isMenuId(token);
const idOf = (token: Token): string => (typeof token === "string" ? token : token.id);

/** Props of {@link Toolbar}. */
export interface ToolbarProps {
  /** Items in order, your own buttons among them; `"|"` is a separator. Default: everything the editor supports. */
  readonly items?: readonly (ToolbarToken | ToolbarCustomItem)[];
  /** Extra controls appended at the end. */
  readonly children?: ReactNode;
  readonly className?: string;
}

/**
 * Fixed formatting toolbar (`role=toolbar`, one tab stop, arrow-key roving that respects RTL).
 * Pointer interaction never moves focus out of the editor, so the selection stays where it was.
 * @example
 * ```tsx
 * import { Toolbar } from "@muharrir/react";
 *
 * export const Short = () => <Toolbar items={["bold", "italic", "|", "link"]} />;
 * ```
 */
export function Toolbar({ items, children, className }: ToolbarProps): React.JSX.Element {
  const { editor, dir, openLink, classNames } = useEditorContext();
  const state = useActiveState();
  const ref = useRef<HTMLDivElement>(null);
  const list: readonly Token[] =
    items ?? defaultToolbar(editor.features, { comments: editor.comments.store !== null });
  const editable = useEditorState(editor, (e) => e.isEditable, Object.is);

  const controls = (): HTMLElement[] =>
    [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])].filter(
      (el) => !el.closest("[data-overflow]") && !el.hidden,
    );
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const all = controls();
    const root = ref.current;
    const at = root ? all.indexOf(activeElementOf(root) as HTMLElement) : -1;
    if (at < 0) return;
    const forward = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
    const backward = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
    let next = -1;
    if (e.key === forward) next = (at + 1) % all.length;
    else if (e.key === backward) next = (at - 1 + all.length) % all.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = all.length - 1;
    else if (e.key === "Escape") {
      editor.focus();
      e.preventDefault();
      return;
    } else return;
    e.preventDefault();
    all[next]?.focus();
  };
  // A toolbar never wraps: what does not fit collapses, from the end, into one trailing "more" menu (menus stay).
  const fitKey = `${list.map(idOf).join(",")}|${dir}|${editor.t.locale}`;
  const hidden = useToolbarFit(ref, fitKey);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const collapsible = (token: Token): token is Exclude<Token, "|" | "heading"> =>
    token !== "|" && token !== "heading";
  const overflowed = list
    .map((token, at) => ({ token, at }))
    .filter(
      ({ token, at }) =>
        hidden.has(at) &&
        collapsible(token) &&
        (isMenu(token)
          ? editor.features.has(menuFeature(token))
          : isOffered(editor, controlOf(editor, token))),
    )
    .map(({ token, at }) => ({ token: token as Exclude<Token, "|" | "heading">, at }));
  // Roving tabindex: the first control is the single tab stop; disabled controls stay focusable (`aria-disabled`).
  const tabStop = (index: number): number => (index === 0 ? 0 : -1);
  const itemDisabled = (spec: ToolbarCustomItem): boolean =>
    !editable || !(spec.can?.(editor, state) ?? true);
  const MENU_ROW = {
    textColor: { icon: "text-color", label: "mark.textColor" },
    highlightColor: { icon: "highlight", label: "mark.highlightColor" },
    fontSize: { icon: "font-size", label: "mark.fontSize" },
    fontFamily: { icon: "paragraph", label: "mark.fontFamily" },
  } as const;
  const moreItems: MenuItemSpec[] = overflowed.map(({ token }) => {
    if (isMenu(token)) {
      const row = MENU_ROW[token as Exclude<ToolbarMenuId, "heading">];
      return {
        id: token,
        label: editor.t.t(row.label),
        icon: <Icon name={row.icon} />,
      };
    }
    const spec = controlOf(editor, token as Plain);
    return {
      id: spec.id,
      label: spec.label,
      icon: spec.glyph ?? (
        <Icon name={spec.icon ?? "more"} {...(spec.mirror ? { mirror: true } : {})} />
      ),
      checked: spec.pressed ? spec.pressed(state) : false,
      disabled: itemDisabled(spec),
      ...(spec.shortcut ? { hint: formatShortcut(spec.shortcut) } : {}),
    };
  });
  const runMore = (id: string): void => {
    setMoreOpen(false);
    const found = overflowed.find((o) => idOf(o.token) === id);
    if (!found) return;
    if (isMenu(found.token)) {
      // The collapsed menu's own button is still in the bar, out of sight at its end: open it from there.
      ref.current?.querySelector<HTMLElement>(`[data-fit="${found.at}"] button`)?.click();
      return;
    }
    controlOf(editor, found.token as Plain).run(editor, { openLink });
    if (id !== "link") editor.focus();
  };

  let index = 0;
  let sep = 0;
  return (
    <div
      ref={ref}
      className={["muharrir-toolbar", classNames?.toolbar, className].filter(Boolean).join(" ")}
      role="toolbar"
      translate="no"
      aria-label={editor.t.t("editor.label")}
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
      onFocus={(e) => syncTabStops(ref.current, e.target)}
    >
      {list.map((token, at) => {
        const fit = { "data-fit": at, ...(hidden.has(at) ? { "data-overflow": "" } : {}) };
        if (token === "|") return <Separator key={`sep-${sep++}`} {...fit} data-fit-kind="sep" />;
        const my = index++;
        if (token === "heading")
          return (
            <span key="heading" className="muharrir-toolbar-cell" {...fit} data-fit-kind="menu">
              <HeadingMenu tabIndex={tabStop(my)} />
            </span>
          );
        if (isMenu(token)) {
          if (!editor.features.has(menuFeature(token))) return null;
          const Gate = {
            textColor: ColorMenuGate,
            highlightColor: HighlightMenuGate,
            fontSize: FontSizeMenuGate,
            fontFamily: FontFamilyMenuGate,
          }[token];
          return (
            <span key={token} className="muharrir-toolbar-cell" {...fit} data-fit-kind="item">
              <Gate tabIndex={tabStop(my)} />
            </span>
          );
        }
        const spec = controlOf(editor, token as Plain);
        if (!isOffered(editor, spec)) return null;
        const disabled = itemDisabled(spec);
        return (
          <IconButton
            key={spec.id}
            icon={spec.icon}
            glyph={spec.glyph}
            label={spec.label}
            {...(spec.shortcut ? { shortcut: formatShortcut(spec.shortcut) } : {})}
            {...(spec.pressed ? { pressed: spec.pressed(state) } : {})}
            {...(spec.mirror ? { mirror: true } : {})}
            aria-disabled={disabled}
            tabIndex={tabStop(my)}
            {...fit}
            data-fit-kind="item"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              spec.run(editor, { openLink });
              if (spec.id !== "link") editor.focus();
            }}
          />
        );
      })}
      <IconButton
        ref={moreButton}
        icon="more"
        label={editor.t.t("editor.more")}
        className="muharrir-toolbar-more"
        data-fit-more=""
        hidden={overflowed.length === 0}
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        tabIndex={hidden.has(0) ? 0 : -1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setMoreOpen((o) => !o)}
      />
      <Menu
        open={moreOpen && overflowed.length > 0}
        anchor={moreButton.current}
        items={moreItems}
        onSelect={runMore}
        onDismiss={() => {
          setMoreOpen(false);
          moreButton.current?.focus();
        }}
        placement="bottom-end"
      />
      {children}
    </div>
  );
}

function syncTabStops(root: HTMLElement | null, focused: EventTarget): void {
  if (!root) return;
  for (const el of root.querySelectorAll<HTMLElement>("button"))
    el.tabIndex = el === focused ? 0 : -1;
}
