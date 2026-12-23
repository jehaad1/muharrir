import type { JSONObject } from "../../internal/json.ts";
import type { AnyFeature } from "../../registry/types.ts";
import type { IslandSearchSupport } from "../../search/islands-contract.ts";
import type { SearchQuery } from "../../search/types.ts";

/** How a nested-editor block keeps its child document (`docs/internals/nested-editors.md §1`): inside the node, or in a store behind an id. */
export type NestedStorage = "attr" | "reference";

/** When the child editor of a nested block is mounted (until then its document renders statically). */
export type NestedLazy = "visible" | "focus" | "eager";

/** What a nested-editor block declared (`defineNestedEditorBlock`); the React layer reads it from the host. */
export interface NestedBlockConfig {
  /** Node type name (= feature id). */
  readonly block: string;
  readonly storage: NestedStorage;
  /** Preset of the child editor when the node does not name one. */
  readonly preset: string;
  /** Features switched on/off in the child, on top of its preset. */
  readonly features: Readonly<Record<string, boolean>>;
  readonly lazy: NestedLazy;
  /** Maximum nesting depth of this block (1 = a child may not contain another island). */
  readonly maxDepth: number;
  /** Reference storage: what to show when the document does not exist. */
  readonly onMissing: "placeholder" | "empty";
  /** `proxy`: the parent's history records child snapshots (attr storage only, `docs/internals/nested-editors.md §5`). */
  readonly history: "isolated" | "proxy";
  /** The feature itself: passed to the child editor so a child can embed the same block (reference chains). */
  readonly feature: AnyFeature | null;
}

/** The attributes an island stores (attr storage: the child document lives in the parent node, `docs/internals/nested-editors.md §1 B`). */
export interface IslandAttrs {
  readonly id: string | null;
  /** The child editor's document (`null` = empty). Attr storage only. */
  readonly doc: JSONObject | null;
  /** Reference storage: the id of the stored document (`null` = not chosen yet). */
  readonly docId: string | null;
  /** Reference storage: cached title/preview for static renders and the loading state. */
  readonly title: string | null;
  readonly preview: string | null;
  /** Preset of the child editor (default `comment`). */
  readonly preset: string;
  /** Accessible name of the island frame. */
  readonly label: string | null;
}

/** One mounted island frame in the parent editor: the host element the child editor renders into, plus its protocol hooks. */
export interface IslandHost {
  readonly id: string;
  /** What the block declared (storage, lazy mode, depth, …). */
  readonly config: NestedBlockConfig;
  /** Element the child editor mounts into (`contenteditable=false`, events isolated from the parent). */
  readonly element: HTMLElement;
  /** Current attributes of the island node (re-read after every `update`). */
  attrs(): IslandAttrs;
  /**
   * Persist the child document into the parent node. Not undoable in the parent (`history:"isolated"`) unless
   * `undoable` (`history:"proxy"`: one parent undo step restores the previous snapshot).
   */
  setDoc(doc: JSONObject | null, options?: { readonly undoable?: boolean }): void;
  /** Reference storage: pick another document, or refresh the cached title/preview (never an undo step). */
  setReference(patch: {
    readonly docId?: string | null;
    readonly title?: string | null;
    readonly preview?: string | null;
  }): void;
  /** `Esc` from the child: node-select the island in the parent and focus the parent synchronously. */
  select(): void;
  /** Hand the caret to the parent just before/after the island (synchronous focus: no lost keystrokes). */
  focusParent(where: "before" | "after"): void;
  /** Whether the parent is currently editable (a read-only parent makes the island read-only). */
  readonly editable: boolean;
  /** The island node is selected in the parent. */
  readonly selected: boolean;
  /**
   * Set by the UI layer: show hit `index` of `query` inside this island (mount it, select the hit). Used by search across
   * islands (EC-NST-22).
   */
  reveal: ((query: SearchQuery, index: number) => void) | null;
  /** Set by the UI layer: focus the child editor (`Enter` on a selected island enters at its start). */
  onEnter: ((where: "start" | "end") => void) | null;
}

/** All islands of one editor; the React layer subscribes to render child editors into the hosts. */
export interface IslandRegistry {
  list(): readonly IslandHost[];
  get(id: string): IslandHost | null;
  /** Called after hosts are added/removed or an island's attributes changed. */
  subscribe(cb: () => void): () => void;
  /** Nested-editor blocks declared by the features of this editor (empty = no islands at all). */
  blocks(): ReadonlyMap<string, NestedBlockConfig>;
  /** @internal Used by features when they are built. */
  declare(config: NestedBlockConfig): void;
  /** @internal The nested-editor feature registers the search/replace support for attr-storage documents. */
  provideSearch(support: IslandSearchSupport): void;
  /** The registered search support (`null` when no nested-editor feature is installed). */
  searchSupport(): IslandSearchSupport | null;
  /** @internal Used by the node view. */
  register(host: IslandHost): () => void;
  /** @internal Used by the node view when its node updated. */
  touch(): void;
}

/** Create the per-editor registry (one per compiled schema, so two editors on a page never share islands). */
export function createIslandRegistry(): IslandRegistry {
  let searchSupport: IslandSearchSupport | null = null;
  const hosts = new Map<string, IslandHost>();
  const declared = new Map<string, NestedBlockConfig>();
  const subscribers = new Set<() => void>();
  let snapshot: readonly IslandHost[] = [];
  const emit = (): void => {
    snapshot = [...hosts.values()];
    for (const cb of [...subscribers]) cb();
  };
  return {
    list: () => snapshot,
    blocks: () => declared,
    declare(config) {
      declared.set(config.block, config);
    },
    provideSearch(support) {
      searchSupport = support;
    },
    searchSupport: () => searchSupport,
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
