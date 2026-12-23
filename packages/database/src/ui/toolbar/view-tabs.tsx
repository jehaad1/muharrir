import { Icon, IconButton, Menu, type MenuEntry, rectOf } from "@muharrir/react";
import { useEffect, useRef, useState } from "react";
import type { View } from "../../model.ts";
import { useDatabaseUI } from "../context.tsx";
import { ADDABLE_VIEWS } from "../view-registry.tsx";

const TYPES = ["table", "board", "list", "gallery", "calendar", "timeline", "chart"] as const;
const ICONS = {
  table: "table",
  board: "board",
  list: "rows",
  gallery: "gallery",
  calendar: "calendar",
  timeline: "timeline",
  chart: "chart",
} as const;

/** Props of {@link ViewTabs}. */
export interface ViewTabsProps {
  readonly onAddView: (type: View["type"]) => void;
}

/** View tabs (`role=tablist`, arrow keys in reading direction) with an add-view menu and a per-view menu (rename, duplicate, delete). */
export function ViewTabs({ onAddView }: ViewTabsProps): React.JSX.Element {
  const { t, dir, schema, savedView, can, adapter, databaseId, selectView } = useDatabaseUI();
  const [menu, setMenu] = useState<"add" | "view" | null>(null);
  const [rename, setRename] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const addAnchor = useRef<HTMLElement | null>(null);
  const tabs = schema.views;
  const editable = can("editView");
  const onKey = (e: React.KeyboardEvent<HTMLElement>, i: number): void => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = tabs[(i + step * (dir === "rtl" ? -1 : 1) + tabs.length) % tabs.length];
    if (next) {
      selectView(next.id);
      refs.current[next.id]?.focus();
    }
  };
  const viewItems: MenuEntry[] = [
    { id: "rename", label: t("database.renameView") },
    { id: "duplicate", label: t("database.duplicateView") },
    ...(tabs.length > 1 ? [{ id: "delete", label: t("database.deleteView") }] : []),
  ];
  const active = tabs.find((v) => v.id === savedView.id);
  const list = useRef<HTMLDivElement>(null);
  const activeId = savedView.id;
  // A tab bar wider than its place scrolls: bring the active tab fully into it (the page itself never moves).
  useEffect(() => {
    const bar = list.current;
    const tab = refs.current[activeId];
    if (!bar || !tab) return;
    const [b, r] = [rectOf(bar), rectOf(tab)];
    if (r.left < b.left) bar.scrollLeft += r.left - b.left;
    else if (r.right > b.right) bar.scrollLeft += r.right - b.right;
  }, [activeId]);
  return (
    <div className="muharrir-db-tabs">
      <div
        ref={list}
        role="tablist"
        aria-label={t("database.views")}
        className="muharrir-db-tablist"
      >
        {tabs.map((v, i) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            ref={(el) => {
              refs.current[v.id] = el;
            }}
            id={`muharrir-db-tab-${v.id}`}
            aria-selected={savedView.id === v.id}
            tabIndex={savedView.id === v.id ? 0 : -1}
            className="muharrir-db-tab"
            onClick={() => selectView(v.id)}
            onDoubleClick={() => {
              if (editable) {
                setDraft(v.name);
                setRename(v.id);
              }
            }}
            onKeyDown={(e) => onKey(e, i)}
          >
            <Icon name={ICONS[v.type]} /> {v.name}
          </button>
        ))}
      </div>
      {rename ? (
        <input
          className="muharrir-db-input"
          // biome-ignore lint/a11y/noAutofocus: rename was started by the user
          autoFocus
          aria-label={t("database.viewName")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const v = tabs.find((x) => x.id === rename);
            setRename(null);
            if (v && draft.trim() && draft !== v.name)
              void adapter.saveView(databaseId, { ...v, name: draft.trim() });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape") setRename(null);
          }}
        />
      ) : null}
      {active && editable ? (
        <IconButton
          ref={(el) => {
            refs.current["menu"] = el;
          }}
          icon="more"
          label={t("database.viewMenu")}
          aria-haspopup="menu"
          onClick={() => setMenu("view")}
        />
      ) : null}
      {editable ? (
        <IconButton
          ref={(el) => {
            addAnchor.current = el;
          }}
          icon="plus"
          label={t("database.addView")}
          aria-haspopup="menu"
          onClick={() => setMenu("add")}
        />
      ) : null}
      {menu === "add" ? (
        <Menu
          open
          anchor={addAnchor.current}
          dir={dir}
          label={t("database.addView")}
          itemRole="menuitem"
          items={TYPES.filter((ty) => ADDABLE_VIEWS.includes(ty)).map((ty) => ({
            id: ty,
            label: t(`database.type.${ty}` as "database.type.table"),
          }))}
          onSelect={(id) => {
            setMenu(null);
            onAddView(id as View["type"]);
          }}
          onDismiss={() => setMenu(null)}
        />
      ) : null}
      {menu === "view" ? (
        <Menu
          open
          anchor={refs.current["menu"] ?? null}
          dir={dir}
          label={t("database.viewMenu")}
          itemRole="menuitem"
          items={viewItems}
          onSelect={(id) => {
            setMenu(null);
            if (id === "rename") {
              setDraft(savedView.name);
              setRename(savedView.id);
            } else if (id === "duplicate")
              void adapter.saveView(databaseId, {
                ...savedView,
                id: `v${Date.now().toString(36)}`,
                name: `${savedView.name} (2)`,
              });
            else if (id === "delete") {
              const other = tabs.find((x) => x.id !== savedView.id);
              void adapter
                .deleteView(databaseId, savedView.id)
                .then(() => other && selectView(other.id));
            }
          }}
          onDismiss={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}
