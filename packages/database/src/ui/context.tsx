import type { MuharrirEditor } from "@muharrir/core";
import { createContext, useContext } from "react";
import type { DatabaseAdapter } from "../adapter.ts";
import type { DatabaseSchema, Field, View } from "../model.ts";
import type { DatabaseHistory } from "../undo.ts";
import type { ValueContext } from "../values.ts";
import type { ViewOverlay } from "../view/model.ts";
import type { ResolvedCapabilities } from "./capabilities.ts";
import type { TitleCache } from "./hooks.ts";

/** Resolve a user id to a display name (people fields, created-by). */
export type UserLookup = (
  id: string,
) => { readonly name: string; readonly avatarUrl?: string } | undefined;

/** Everything the views share (one provider per mounted database). */
export interface DatabaseUI {
  readonly editor: MuharrirEditor;
  readonly adapter: DatabaseAdapter;
  readonly databaseId: string;
  readonly schema: DatabaseSchema;
  /** The active view with the viewer's unsaved edits applied. */
  readonly view: View;
  /** The active view as saved. */
  readonly savedView: View;
  readonly fields: readonly Field[];
  readonly fieldMap: ReadonlyMap<string, Field>;
  /** Locale + clock + computed formulas of the loaded rows. */
  readonly ctx: ValueContext;
  readonly history: DatabaseHistory;
  /** Titles of linked rows (relation cells). */
  readonly titles: TitleCache;
  readonly overlay: ViewOverlay;
  readonly setOverlay: (next: ViewOverlay) => void;
  /** Change the view: saved when the viewer may edit views, otherwise kept as a private draft. */
  readonly editView: (next: View) => void;
  readonly can: (action: Parameters<DatabaseAdapter["can"]>[0]) => boolean;
  readonly t: MuharrirEditor["t"]["t"];
  readonly dir: "ltr" | "rtl";
  readonly announce: (message: string) => void;
  readonly onOpenRow: ((rowId: string) => void) | undefined;
  readonly users: UserLookup | undefined;
  /** A just-created row the views should focus (and start editing) once it appears. */
  readonly pendingRow: string | null;
  readonly setPendingRow: (id: string | null) => void;
  /** Switch the active view (stored on the block, not in the document history). */
  readonly selectView: (id: string) => void;
  /** The database is read-only for this viewer. */
  readonly readOnly: boolean;
  /** Direct-manipulation switches, already combined with permissions. */
  readonly cap: ResolvedCapabilities;
}

/** @internal */
export const DatabaseUIContext: React.Context<DatabaseUI | null> = createContext<DatabaseUI | null>(
  null,
);

/** The shared database UI state (throws outside `<DatabaseView>`). */
export function useDatabaseUI(): DatabaseUI {
  const ui = useContext(DatabaseUIContext);
  if (!ui)
    throw new Error("Database components must render inside <DatabaseView> or <DatabaseBlocks>.");
  return ui;
}
