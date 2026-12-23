import type { Store } from "@muharrir/core";
import type {
  CellValue,
  DatabaseSchema,
  Row,
  RowId,
  RowPage,
  RowQuery,
  SchemaOp,
  View,
  ViewId,
} from "./model.ts";

/** State of a schema subscription. */
export type SchemaState = DatabaseSchema | "loading" | "notFound";

/** Where to put a row: next to another row (omit both = the end). */
export interface RowPosition {
  readonly before?: RowId;
  readonly after?: RowId;
}

/** What `can()` is asked about. */
export type DatabaseAction = "createRow" | "updateRow" | "deleteRow" | "editSchema" | "editView";

/** Template for `createDatabase`. */
export type DatabaseTemplate = "tasks" | "crm" | "blank";

/**
 * The host's database (docs/internals/database.md §3): async, reactive, JSON-safe. Rows live in the host's store (Convex, SQL, …);
 * the editor only holds a reference (`databaseId`). Implementations enforce permissions — the UI calls `can()` only to
 * hide controls.
 */
export interface DatabaseAdapter {
  /** Fields and views of a database (reactive). */
  schema(databaseId: string): Store<SchemaState>;
  /** One page of rows for a query (reactive: updates when matching rows change). */
  rows(databaseId: string, query: RowQuery): Store<RowPage | "loading">;
  createRow(
    databaseId: string,
    values?: Readonly<Record<string, CellValue>>,
    at?: RowPosition,
  ): Promise<RowId>;
  updateRow(rowId: RowId, patch: Readonly<Record<string, CellValue>>): Promise<void>;
  deleteRows(rowIds: readonly RowId[]): Promise<void>;
  moveRow(rowId: RowId, at: RowPosition): Promise<void>;
  updateSchema(databaseId: string, ops: readonly SchemaOp[]): Promise<void>;
  saveView(databaseId: string, view: View): Promise<void>;
  deleteView(databaseId: string, id: ViewId): Promise<void>;
  /** Slash `/database`: create a database (and return its id). */
  createDatabase?(init: {
    readonly name: string;
    readonly template?: DatabaseTemplate;
  }): Promise<string>;
  /** "Duplicate with data". */
  duplicateDatabase?(databaseId: string): Promise<string>;
  /** Re-insert rows with their original ids and order (database undo of a delete). */
  restoreRows?(databaseId: string, rows: readonly Row[]): Promise<void>;
  /** Display titles of rows of `databaseId` (relation cells); rows that do not exist are omitted. */
  titles?(databaseId: string, rowIds: readonly RowId[]): Promise<Readonly<Record<RowId, string>>>;
  /** The databases a relation can point to (the field editor's target picker). */
  databases?(): Promise<readonly { readonly id: string; readonly name: string }[]>;
  can(action: DatabaseAction, databaseId?: string): boolean;
}
