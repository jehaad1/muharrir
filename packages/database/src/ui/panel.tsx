import { Popover } from "@muharrir/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";

/** Tells the enclosing {@link Panel} that a menu opened (`true`) or closed (`false`) on top of it. */
type NestedMenu = (open: boolean) => void;
const NestedMenuContext = createContext<NestedMenu>(() => undefined);

/** For a control that opens a menu: report its open state to the panel around it (does nothing outside a panel). */
export function useNestedMenu(): NestedMenu {
  const report = useContext(NestedMenuContext);
  const open = useRef(false);
  // A control that unmounts with its menu open must not leave the panel undismissable.
  useEffect(
    () => () => {
      if (open.current) report(false);
    },
    [report],
  );
  return useCallback(
    (on) => {
      if (open.current === on) return;
      open.current = on;
      report(on);
    },
    [report],
  );
}

/**
 * The database's popover: the editor's `Popover` that stays open while a menu of one of its controls is dismissed, so
 * `Esc` closes one layer at a time.
 */
export function Panel({
  anchor,
  dir,
  label,
  onDismiss,
  children,
}: {
  readonly anchor: HTMLElement | null;
  readonly dir: "ltr" | "rtl";
  readonly label: string;
  readonly onDismiss: () => void;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const menus = useRef(0);
  /** How many menus were open when the latest press or key began: such a press closes the menu, not the panel. */
  const menusAtPress = useRef(0);
  const latest = useRef(onDismiss);
  latest.current = onDismiss;
  const nested = useMemo<NestedMenu>(
    () => (on) => {
      menus.current += on ? 1 : -1;
    },
    [],
  );
  const dismiss = useCallback((reason: "escape" | "outside" | "detached"): void => {
    if (reason === "detached" || menusAtPress.current === 0) latest.current();
  }, []);
  useEffect(() => {
    const win = anchor?.ownerDocument.defaultView;
    if (!anchor || !win) return;
    const root = anchor.closest(".muharrir-root");
    // On the window: before the menu and the popover, which listen on the document, hear of it.
    const onPress = (e: Event): void => {
      menusAtPress.current = menus.current;
      if (e.type !== "pointerdown" || !root) return;
      // The popover ignores a press inside the editor, and the whole database is inside it. Its own button toggles it.
      const path = e.composedPath();
      if (path.includes(root) && !path.includes(anchor)) dismiss("outside");
    };
    win.addEventListener("pointerdown", onPress, true);
    win.addEventListener("keydown", onPress, true);
    return () => {
      win.removeEventListener("pointerdown", onPress, true);
      win.removeEventListener("keydown", onPress, true);
    };
  }, [anchor, dismiss]);
  return (
    <NestedMenuContext.Provider value={nested}>
      <Popover anchor={anchor} open dir={dir} label={label} onDismiss={dismiss}>
        {children}
      </Popover>
    </NestedMenuContext.Provider>
  );
}
