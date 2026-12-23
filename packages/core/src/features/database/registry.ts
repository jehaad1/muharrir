/** Attributes of a `database` block: a reference to the host's database, never the rows (docs/internals/database.md §1). */
export interface DatabaseRefAttrs {
  readonly id: string | null;
  readonly databaseId: string | null;
  /** Active view (`null` = the database's first view). */
  readonly viewId: string | null;
  /** Fixed block height in px (`null` = grow with the content up to the view's own limit). */
  readonly height: number | null;
  /** Show the database title above the views (`null` = yes). */
  readonly showTitle: boolean | null;
}

/** The view kinds a slash preset can start with. */
export type DatabaseViewKind =
  | "table"
  | "board"
  | "list"
  | "gallery"
  | "calendar"
  | "timeline"
  | "chart";

/** What `/database` asks the host to create. */
export interface DatabaseCreateInit {
  readonly template?: "tasks" | "crm" | "blank";
  /** Open on this view type (`/board` → a board). */
  readonly view?: DatabaseViewKind;
}

/** What the host's adapter answers. */
export interface DatabaseCreated {
  readonly databaseId: string;
  readonly viewId?: string | null;
}

/** Installed by the UI layer (`<DatabaseBlocks adapter>`): how new databases are made. */
export interface DatabaseProvider {
  create(init: DatabaseCreateInit): Promise<DatabaseCreated>;
}

/** One mounted database block: the host element the views render into, plus its protocol hooks. */
export interface DatabaseHost {
  readonly id: string;
  readonly element: HTMLElement;
  attrs(): DatabaseRefAttrs;
  /** Change the active view / height / title flag. Not an undo step (view state is not document content). */
  setAttrs(patch: Partial<Pick<DatabaseRefAttrs, "viewId" | "height" | "showTitle">>): void;
  /** Node-select the block in the page (`Esc` from the grid). */
  select(): void;
  /** Hand the caret to the page just before / after the block (arrow keys at the grid edges). */
  focusParent(where: "before" | "after"): void;
  /** Delete the block ("Database unavailable → Remove block"). */
  remove(): void;
  readonly editable: boolean;
  readonly selected: boolean;
  /** Set by the UI layer: focus the grid (`Enter` on a node-selected block). */
  onEnter: (() => void) | null;
}

/** All database blocks of one editor, plus the creation provider. */
export interface DatabaseRegistry {
  list(): readonly DatabaseHost[];
  get(id: string): DatabaseHost | null;
  subscribe(cb: () => void): () => void;
  /** @internal Used by the node view. */
  register(host: DatabaseHost): () => void;
  /** @internal Used by the node view when its node updated. */
  touch(): void;
  /** The host's way to create databases (set by `<DatabaseBlocks>`; `null` hides the slash items). */
  provider: DatabaseProvider | null;
}

/** Create the per-editor registry (one per compiled schema: two editors on a page never share blocks). */
export function createDatabaseRegistry(): DatabaseRegistry {
  const hosts = new Map<string, DatabaseHost>();
  const subscribers = new Set<() => void>();
  let snapshot: readonly DatabaseHost[] = [];
  const emit = (): void => {
    snapshot = [...hosts.values()];
    for (const cb of [...subscribers]) cb();
  };
  return {
    provider: null,
    list: () => snapshot,
    get: (id) => hosts.get(id) ?? null,
    subscribe(cb) {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    register(host) {
      hosts.set(host.id, host);
      emit();
      return () => {
        if (hosts.get(host.id) === host) hosts.delete(host.id);
        emit();
      };
    },
    touch: emit,
  };
}
