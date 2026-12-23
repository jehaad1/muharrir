import { useEffect, useRef, useState } from "react";
import type { CellValue, Field, Row } from "../model.ts";
import { cellOf, cellText } from "../values.ts";
import { useDatabaseUI } from "./context.tsx";
import { PropView } from "./prop-view.tsx";

/** The first image of a row, from a files field (image mime / extension) or a URL field. */
export function coverOf(row: Row, field: Field | undefined): string | null {
  if (!field) return null;
  const v = row.values[field.id];
  const isImage = (url: string, mime?: string): boolean =>
    (mime?.startsWith("image/") ?? false) || /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(url);
  const safe = (url: string): string | null =>
    /^(https?:|\/|data:image\/(png|jpeg|gif|webp|avif);)/i.test(url) ? url : null;
  if (field.type === "files" && Array.isArray(v)) {
    const f = (v as readonly { url: string; mime?: string }[]).find((x) => isImage(x.url, x.mime)); // as-ok: files field
    return f ? safe(f.url) : null;
  }
  if (field.type === "url" && typeof v === "string" && isImage(v)) return safe(v);
  return null;
}

/** Props of {@link Card}. */
export interface CardProps {
  readonly row: Row;
  readonly title: Field | undefined;
  readonly fields: readonly Field[];
  readonly cover?: string | null;
  readonly fit?: "cover" | "contain";
  readonly focused: boolean;
  readonly selected?: boolean;
  readonly draggable: boolean;
  readonly editingTitle: boolean;
  readonly onFocusCard: () => void;
  readonly onEditTitle: (editing: boolean) => void;
  readonly onPointerDown?: ((e: React.PointerEvent<HTMLElement>) => void) | undefined;
  readonly onKeyDown?: ((e: React.KeyboardEvent<HTMLElement>) => void) | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly menu?: React.ReactNode;
  /** Render the card as a list item itself (gallery); boards wrap cards in their own `listitem`. */
  readonly asListItem?: boolean;
}

/**
 * One card (board and gallery): title (editable in place), cover, and the chosen properties as read-only cells.
 * The card is a single tab stop (roving by the parent view); Enter opens or edits, F2 edits the title.
 */
export function Card(p: CardProps): React.JSX.Element {
  const ui = useDatabaseUI();
  const { t, ctx, history } = ui;
  const ref = useRef<HTMLElement | null>(null);
  const titleText = p.title ? cellText(p.title, cellOf(p.row, p.title, ctx), ctx) : "";
  const [draft, setDraft] = useState(titleText);
  useEffect(() => {
    if (p.editingTitle) setDraft(titleText);
  }, [p.editingTitle, titleText]);
  const commit = (): void => {
    p.onEditTitle(false);
    if (p.title && draft !== titleText)
      void history.updateRow(p.row, { [p.title.id]: (draft === "" ? null : draft) as CellValue });
  };
  const Tag = p.asListItem ? "div" : "article";
  return (
    <Tag
      ref={ref as React.Ref<HTMLDivElement>}
      className="muharrir-db-card"
      {...(p.asListItem ? { role: "listitem" } : {})}
      tabIndex={p.focused ? 0 : -1}
      data-row={p.row.id}
      aria-label={titleText || t("database.board.cardTitle")}
      {...(p.selected ? { "aria-current": true } : {})}
      onFocus={p.onFocusCard}
      onKeyDown={p.onKeyDown}
      onPointerDown={p.onPointerDown}
      onDoubleClick={() => p.title && ui.can("updateRow") && p.onEditTitle(true)}
      onClick={() => p.onOpen?.()}
    >
      {p.cover ? (
        <img
          className="muharrir-db-card__cover"
          src={p.cover}
          alt=""
          loading="lazy"
          decoding="async"
          data-fit={p.fit ?? "cover"}
        />
      ) : null}
      <div className="muharrir-db-card__body">
        {p.editingTitle ? (
          <input
            className="muharrir-db-cell-input"
            // biome-ignore lint/a11y/noAutofocus: editing was explicitly started by the user
            autoFocus
            dir="auto"
            value={draft}
            aria-label={p.title?.name ?? ""}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") commit();
              else if (e.key === "Escape") {
                p.onEditTitle(false);
                ref.current?.focus();
              }
            }}
          />
        ) : (
          <div className="muharrir-db-card__title" dir="auto">
            {titleText || (
              <span className="muharrir-db-muted">{t("database.board.cardTitle")}</span>
            )}
          </div>
        )}
        <div className="muharrir-db-card__props">
          {p.fields.map((f) => (
            <PropView key={f.id} row={p.row} field={f} className="muharrir-db-card__prop" />
          ))}
        </div>
      </div>
      {p.menu}
    </Tag>
  );
}
