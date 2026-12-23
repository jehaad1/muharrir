import { createStore, type Store } from "@muharrir/core";
import type { DatabaseAdapter, RowPosition } from "./adapter.ts";
import type { CellValue, Row, RowId } from "./model.ts";

/** One undoable step as a pair of closures (inverse and re-apply). */
interface Entry {
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
}

/** Session-local undo/redo for database edits (PM history does not cover adapter state; docs/internals/database.md §6). */
export interface DatabaseHistory {
  readonly databaseId: string;
  /** Update cells; `row` supplies the previous values so the inverse is exact. */
  updateRow(row: Row, patch: Readonly<Record<string, CellValue>>): Promise<void>;
  createRow(values?: Readonly<Record<string, CellValue>>, at?: RowPosition): Promise<RowId>;
  deleteRows(rows: readonly Row[]): Promise<void>;
  /** `previous` = the neighbors the row had before the move. */
  moveRow(row: Row, at: RowPosition, previous: RowPosition): Promise<void>;
  /** Run several edits as ONE undo step (a card drop = value change + reorder). */
  batch<T>(run: () => Promise<T>): Promise<T>;
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  readonly canUndo: Store<boolean>;
  readonly canRedo: Store<boolean>;
  clear(): void;
}

/** Entries kept (oldest dropped). */
export const HISTORY_LIMIT = 50;

/** Inverse patch of `patch` against the row's current values (`null` = the cell was empty, so undo clears it). */
export function inversePatch(
  row: Row,
  patch: Readonly<Record<string, CellValue>>,
): Readonly<Record<string, CellValue>> {
  const inverse: Record<string, CellValue> = {};
  for (const key of Object.keys(patch)) inverse[key] = row.values[key] ?? null;
  return inverse;
}

/**
 * Wrap an adapter with a bounded undo stack for one database. Each call performs the edit and records its inverse;
 * `undo()`/`redo()` replay them. A new edit clears the redo stack. A failed edit records nothing.
 *
 * @example
 * const history = createDatabaseHistory(adapter, "db1");
 * await history.updateRow(row, { title: "New" });
 * await history.undo();
 * @since 1.0.0
 */
export function createDatabaseHistory(
  adapter: DatabaseAdapter,
  databaseId: string,
  limit: number = HISTORY_LIMIT,
): DatabaseHistory {
  const undos: Entry[] = [];
  const redos: Entry[] = [];
  const canUndo = createStore(false);
  const canRedo = createStore(false);
  const sync = (): void => {
    canUndo.set(undos.length > 0);
    canRedo.set(redos.length > 0);
  };
  let group: Entry[] | null = null;
  const push = (entry: Entry): void => {
    if (group) {
      group.push(entry);
      return;
    }
    undos.push(entry);
    if (undos.length > limit) undos.shift();
    redos.length = 0;
    sync();
  };
  // Re-creating a deleted row needs the adapter to honor ids; fall back to a fresh row when it cannot.
  const restore = async (rows: readonly Row[]): Promise<void> => {
    if (adapter.restoreRows) await adapter.restoreRows(databaseId, rows);
    else for (const r of rows) await adapter.createRow(databaseId, r.values);
  };
  return {
    databaseId,
    canUndo,
    canRedo,
    async updateRow(row, patch) {
      const inverse = inversePatch(row, patch);
      await adapter.updateRow(row.id, patch);
      push({
        undo: () => adapter.updateRow(row.id, inverse),
        redo: () => adapter.updateRow(row.id, patch),
      });
    },
    async createRow(values, at) {
      let id = await adapter.createRow(databaseId, values, at);
      push({
        undo: () => adapter.deleteRows([id]),
        redo: async () => {
          id = await adapter.createRow(databaseId, values, at);
        },
      });
      return id;
    },
    async deleteRows(rows) {
      await adapter.deleteRows(rows.map((r) => r.id));
      push({ undo: () => restore(rows), redo: () => adapter.deleteRows(rows.map((r) => r.id)) });
    },
    async moveRow(row, at, previous) {
      await adapter.moveRow(row.id, at);
      push({
        undo: () => adapter.moveRow(row.id, previous),
        redo: () => adapter.moveRow(row.id, at),
      });
    },
    async batch(run) {
      if (group) return run(); // nested: join the outer step
      group = [];
      try {
        return await run();
      } finally {
        const entries = group;
        group = null;
        if (entries.length > 0)
          push({
            undo: async () => {
              for (const e of [...entries].reverse()) await e.undo();
            },
            redo: async () => {
              for (const e of entries) await e.redo();
            },
          });
      }
    },
    async undo() {
      const entry = undos.pop();
      if (!entry) return false;
      await entry.undo();
      redos.push(entry);
      sync();
      return true;
    },
    async redo() {
      const entry = redos.pop();
      if (!entry) return false;
      await entry.redo();
      undos.push(entry);
      sync();
      return true;
    },
    clear() {
      undos.length = 0;
      redos.length = 0;
      sync();
    },
  };
}
