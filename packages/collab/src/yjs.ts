import {
  createKernelExtension,
  createStore,
  type JSONObject,
  MuharrirError,
  type PresenceAdapter,
  type SyncAdapter,
  type SyncHost,
  type SyncStatus,
  type UserRef,
} from "@muharrir/core";
import {
  defaultDeleteFilter,
  defaultProtectedNodes,
  prosemirrorJSONToYXmlFragment,
  redo,
  undo,
  ySyncPlugin,
  ySyncPluginKey,
  yUndoPlugin,
  yUndoPluginKey,
} from "y-prosemirror";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { yjsPresence } from "./presence.ts";

/**
 * The slice of a Yjs provider (y-websocket, Hocuspocus, PartyKit, …) the adapter needs. It listens to `sync` /
 * `synced` and `status`, and, from providers that have them, to `unsyncedChanges` (the server acknowledges: the
 * number is taken as it is) and `authenticationFailed` (the server refuses: the editor becomes read-only).
 */
export interface YProviderLike {
  readonly awareness?: Awareness;
  /** `true` once the initial state has been exchanged. */
  readonly synced?: boolean;
  on(event: string, listener: (...args: never[]) => void): void;
  off?(event: string, listener: (...args: never[]) => void): void;
}

/** Options of {@link yjsSync}. */
export interface YjsSyncOptions {
  readonly doc: Y.Doc;
  /** Name of the `Y.XmlFragment` that holds the document (default `"muharrir"`). */
  readonly fragment?: string;
  readonly provider?: YProviderLike | null;
  /** Presence channel; defaults to the provider's awareness, or a local one. */
  readonly awareness?: Awareness;
  readonly user?: UserRef;
  /**
   * New-document seeding (`docs/internals/collaboration.md §3.2`): ONLY the client that created the document id passes `creator: true`; it
   * seeds after the first sync, and only if the fragment is still empty. Everyone else waits for the content.
   */
  readonly seed?: { readonly creator: boolean; readonly content: () => JSONObject };
  /**
   * Offline persistence (`yjsStorePersistence`, or `y-indexeddb`): `(doc) => ({ destroy, whenLoaded? })`. The adapter
   * seeds a new document only after `whenLoaded`, so a reload never seeds a second copy next to the stored one.
   */
  readonly persistence?: (doc: Y.Doc) => {
    destroy(): void;
    readonly whenLoaded?: Promise<unknown>;
  };
  /** Schema/library version advertised to peers; a peer with a HIGHER schema makes this client read-only. */
  readonly version?: { readonly schema: number; readonly lib?: string };
  /** Banner text when the server denies access (the editor becomes read-only; unsent changes stay in the document). */
  readonly deniedMessage?: string;
}

/** A Yjs adapter and its presence channel. */
export interface YjsSync extends SyncAdapter {
  readonly kind: "yjs";
  readonly presence: PresenceAdapter;
  readonly awareness: Awareness;
}

const SEEDED = "seeded";
const GONE = "Sync destroyed with changes pending.";

/**
 * Yjs sync (`docs/internals/collaboration.md §3`): CRDT documents through any provider. The adapter owns undo (Yjs `UndoManager`, history is
 * removed by the editor), never lets the id plugin assign ids inside remote transactions, and gates on the peers'
 * schema version.
 * @example
 * ```tsx
 * import { yjsSync } from "@muharrir/collab";
 * import { Editor } from "@muharrir/react";
 * import * as Y from "yjs";
 *
 * const sync = yjsSync({ doc: new Y.Doc() });
 * export const Page = () => <Editor preset="blocks" sync={sync} />;
 * ```
 */
export function yjsSync(options: YjsSyncOptions): YjsSync {
  const { doc } = options;
  const fragment = doc.getXmlFragment(options.fragment ?? "muharrir");
  const provider = options.provider ?? null;
  const awareness = options.awareness ?? provider?.awareness ?? new Awareness(doc);
  const ownsAwareness = awareness !== options.awareness && awareness !== provider?.awareness;
  const status = createStore<SyncStatus>(
    provider && provider.synced !== true ? "connecting" : "synced",
  );
  const pending = createStore(0);
  const persistence = options.persistence?.(doc) ?? null;
  const presence = yjsPresence(awareness, options.user);
  let host: SyncHost | null = null;
  const cleanups: (() => void)[] = [];

  let denied: MuharrirError | null = null;
  let destroyed = false;
  /** The provider counts what the server has not acknowledged; until it says so the adapter counts itself. */
  let acknowledges = false;

  // A provider without acknowledgements sends at once while it is connected: then nothing waits here. What is written
  // while the line is down waits for the next exchange of states. Without a provider nothing is ever pending.
  const onUpdate = (_u: Uint8Array, _origin: unknown, _doc: Y.Doc, tr: Y.Transaction): void => {
    if (!provider || acknowledges || !tr.local || status.getSnapshot() === "synced") return;
    pending.set(pending.getSnapshot() + 1);
  };
  doc.on("update", onUpdate);
  cleanups.push(() => doc.off("update", onUpdate));

  const markSynced = (): void => {
    if (denied) return;
    status.set("synced");
    if (!acknowledges) pending.set(0);
  };
  /** The server refused us: read-only, and say so. The document keeps what was not sent. */
  const deny = (reason: unknown): void => {
    if (denied) return;
    denied = new MuharrirError("E_POLICY", "Sync was denied by the server.", {}, { cause: reason });
    status.set("error");
    host?.lock(
      options.deniedMessage ??
        "Your access to this document was removed. Your unsent changes are still here: copy or export them before leaving.",
    );
    for (const w of [...waiters]) w();
  };
  /** Woken when the adapter is refused or destroyed: nothing will be sent any more. */
  const waiters = new Set<() => void>();
  if (provider) {
    const onSync = (isSynced?: boolean): void => {
      if (isSynced === false) return;
      markSynced();
      seedIfNeeded();
    };
    const onStatus = (event: { status?: string }): void => {
      if (denied) return;
      if (event?.status === "disconnected") status.set("offline");
      else if (event?.status === "connecting") status.set("connecting");
    };
    provider.on("sync", onSync as never); // as-ok: provider event signatures differ per library
    provider.on("synced", onSync as never);
    const onUnsynced = (event: number | { readonly number?: number }): void => {
      acknowledges = true;
      pending.set(Math.max(0, (typeof event === "number" ? event : event?.number) ?? 0));
    };
    provider.on("status", onStatus as never);
    provider.on("unsyncedChanges", onUnsynced as never);
    provider.on("authenticationFailed", deny as never);
    cleanups.push(() => {
      provider.off?.("unsyncedChanges", onUnsynced as never);
      provider.off?.("authenticationFailed", deny as never);
      provider.off?.("sync", onSync as never);
      provider.off?.("synced", onSync as never);
      provider.off?.("status", onStatus as never);
    });
  }

  function seedIfNeeded(): void {
    // Stored state first: seeding before it is applied would put the seed next to the persisted content (two copies).
    if (persistence?.whenLoaded !== undefined) void persistence.whenLoaded.then(seedNow);
    else seedNow();
  }

  function seedNow(): void {
    const seed = options.seed;
    if (!seed?.creator || !host || host.isDestroyed()) return;
    const meta = doc.getMap("muharrir-meta");
    if (fragment.length > 0 || meta.get(SEEDED) === true) return;
    // Written straight into the shared fragment (not through the view): works before the editor is mounted, and the
    // binding renders it. The content passes the same normalizer as any load, so every block has its id.
    const json = host.load(seed.content());
    const schema = host.kernel.state.schema;
    doc.transact(() => {
      meta.set(SEEDED, true);
      prosemirrorJSONToYXmlFragment(schema, json, fragment);
    });
  }

  // Version gate: a peer on a NEWER schema means we must not write (it could corrupt their view / ours).
  const gate = (): void => {
    const mine = options.version?.schema;
    if (mine === undefined || !host) return;
    for (const [id, raw] of awareness.getStates()) {
      const theirs = (raw as { schemaVersion?: number }).schemaVersion;
      if (id !== awareness.clientID && typeof theirs === "number" && theirs > mine) {
        host.lock("A newer version of the editor is required to edit this document.");
        return;
      }
    }
  };
  if (options.version) {
    awareness.setLocalStateField("schemaVersion", options.version.schema);
    awareness.setLocalStateField("libVersion", options.version.lib ?? "0");
    awareness.on("change", gate);
    cleanups.push(() => awareness.off("change", gate));
  }

  // The undo plugin's view destroys its manager whenever plugin views are rebuilt (the kernel reconfigures the state at
  // mount), which would silently detach it from the document. The adapter owns the manager's lifetime instead.
  const undoManager = new Y.UndoManager(fragment, {
    trackedOrigins: new Set([ySyncPluginKey]),
    deleteFilter: (item) => defaultDeleteFilter(item, defaultProtectedNodes),
    captureTransaction: (tr) => tr.meta.get("addToHistory") !== false,
  });
  const destroyUndoManager = undoManager.destroy.bind(undoManager);
  undoManager.destroy = (): void => undefined;
  cleanups.push(destroyUndoManager);

  const adapter: YjsSync = {
    kind: "yjs",
    capabilities: {
      remoteCarets: true,
      offline: persistence !== null,
      serverTransforms: false,
      undo: "yjs",
    },
    initial: null,
    awareness,
    presence,
    status,
    pending,
    extensions: () => [
      createKernelExtension({
        name: "muharrirYjs",
        priority: 50,
        plugins: () => [ySyncPlugin(fragment), yUndoPlugin({ undoManager })],
        commands: {
          // The binding dispatches the resulting transaction itself: stop the command chain from dispatching a stale one.
          undo:
            () =>
            ({ state, tr }) => {
              tr.setMeta("preventDispatch", true);
              return undo(state);
            },
          redo:
            () =>
            ({ state, tr }) => {
              tr.setMeta("preventDispatch", true);
              return redo(state);
            },
        },
        keys: { "Mod-z": "undo", "Mod-y": "redo", "Shift-Mod-z": "redo" },
      }),
    ],
    undoState(state) {
      const plugin = yUndoPluginKey.getState(state as never) as // as-ok: plugin state shape
        | {
            hasUndoOps?: boolean;
            hasRedoOps?: boolean;
            undoManager?: { undoStack: unknown[]; redoStack: unknown[] };
          }
        | undefined;
      return {
        // The manager's stacks are the truth; `hasUndoOps` is only refreshed lazily by the plugin's own view.
        canUndo: (plugin?.undoManager?.undoStack.length ?? 0) > 0 || plugin?.hasUndoOps === true,
        canRedo: (plugin?.undoManager?.redoStack.length ?? 0) > 0 || plugin?.hasRedoOps === true,
      };
    },
    attach(h) {
      host = h;
      gate();
      // Refused before the editor was there: tell it now.
      if (denied) {
        const { cause } = denied;
        denied = null;
        deny(cause);
        return;
      }
      if (!provider || provider.synced === true) seedIfNeeded();
    },
    flush() {
      return new Promise<void>((resolve, reject) => {
        const settle = (): void => {
          const gone = denied ?? (destroyed ? new MuharrirError("E_ABORTED", GONE) : null);
          if (pending.getSnapshot() > 0 && !gone) return;
          off();
          waiters.delete(settle);
          if (pending.getSnapshot() === 0) resolve();
          else reject(gone);
        };
        const off = pending.subscribe(settle);
        waiters.add(settle);
        settle();
      });
    },
    destroy() {
      destroyed = true;
      for (const w of [...waiters]) w();
      for (const c of cleanups.splice(0)) c();
      presence.destroy?.();
      persistence?.destroy();
      if (ownsAwareness) awareness.destroy();
    },
  };
  return adapter;
}
