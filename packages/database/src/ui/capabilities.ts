import type { DatabaseAction } from "../adapter.ts";

/**
 * Switches for the direct-manipulation features of a database (all default `true`). Each one is ANDed with what the
 * adapter's `can()` allows and with the editor being editable, so a switch can only take an ability away.
 *
 * @example
 * <DatabaseBlocks adapter={adapter} capabilities={{ reorderFields: false, createRange: false }} />
 * @since 1.0.0
 */
export interface DatabaseCapabilities {
  /** Drag rows (table), cards (list, gallery, board) to reorder them (needs the manual order, no sort). */
  readonly reorderRows?: boolean;
  /** Drag column headers (table) to reorder the fields of the view; `Alt+Shift+←/→` from the keyboard. */
  readonly reorderFields?: boolean;
  /** Drag board columns by their header to reorder them. */
  readonly reorderColumns?: boolean;
  /** The "+" handle under the rows: click adds one, drag adds several. */
  readonly addRows?: boolean;
  /** The "+" handle after the last column: click adds one text field, drag adds several. */
  readonly addFields?: boolean;
  /** Add a board column (a select option of the grouping field). */
  readonly addColumns?: boolean;
  /** Drag across empty days / hours (calendar, timeline) to create an event spanning them. */
  readonly createRange?: boolean;
}

/** What the views read: every switch already combined with permissions. */
export type ResolvedCapabilities = Readonly<Required<DatabaseCapabilities>>;

/** Combine the host's switches with what this viewer may do. */
export function resolveCapabilities(
  option: DatabaseCapabilities | undefined,
  can: (action: DatabaseAction) => boolean,
): ResolvedCapabilities {
  const on = (key: keyof DatabaseCapabilities): boolean => option?.[key] !== false;
  return {
    reorderRows: on("reorderRows") && can("updateRow"),
    reorderFields: on("reorderFields") && can("editView"),
    reorderColumns: on("reorderColumns") && can("editSchema"),
    addRows: on("addRows") && can("createRow"),
    addFields: on("addFields") && can("editSchema"),
    addColumns: on("addColumns") && can("editSchema"),
    createRange: on("createRange") && can("createRow"),
  };
}
