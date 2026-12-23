/**
 * The sync semantics of the reference backend, as pure functions over a tiny storage interface (`SyncStore`).
 * `convex/sync.ts` binds them to Convex tables; the tests bind them to memory and run real `convexSync` clients on top.
 * The server is BLIND: steps are opaque JSON strings, it never needs the editor schema.
 */

/** Limits that keep one client from filling the table or stalling the others. */
export interface SyncLimits {
  readonly maxStepsPerSubmit: number;
  readonly maxStepBytes: number;
  readonly maxSnapshotBytes: number;
}

/** Safe defaults (generous for typing, small enough to bound an abusive client). */
export const DEFAULT_LIMITS: SyncLimits = {
  maxStepsPerSubmit: 200,
  maxStepBytes: 256 * 1024,
  maxSnapshotBytes: 8 * 1024 * 1024,
};

/** What the model needs from storage. Convex binds it to `ctx.db`; versions are the step-log length. */
export interface SyncStore {
  /** The latest snapshot, or `null` when the document does not exist. */
  getSnapshot(): Promise<{ readonly content: string; readonly version: number } | null>;
  /** Insert the first snapshot (version 0). Must not overwrite an existing document. */
  insertSnapshot(content: string): Promise<void>;
  /** Replace the stored snapshot. */
  putSnapshot(version: number, content: string): Promise<void>;
  /** Number of steps in the log = the latest version. */
  latestVersion(): Promise<number>;
  /** Steps with index ≥ `from`, in order, with their authors. */
  readSteps(from: number): Promise<readonly { step: string; clientId: string }[]>;
  /** Append steps after `latest` (called only after the version check). */
  appendSteps(latest: number, steps: readonly string[], clientId: string): Promise<void>;
}

/** The server-side surface `convexSync` talks to (`ConvexSyncApi` minus `watch`, which is a query subscription). */
export interface SyncModel {
  create(content: string): Promise<void>;
  getSnapshot(): Promise<{ readonly content: string; readonly version: number } | null>;
  submitSnapshot(version: number, content: string): Promise<void>;
  getSteps(version: number): Promise<{ steps: string[]; clientIds: string[] }>;
  submitSteps(
    version: number,
    steps: readonly string[],
    clientId: string,
  ): Promise<{ status: "synced" | "needs-rebase" }>;
  latestVersion(): Promise<number>;
}

/** Thrown for requests no honest client sends (the Convex wrapper turns it into a `ConvexError`). */
export class SyncRejected extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SyncRejected";
    this.code = code;
  }
}

const bytes = (text: string): number => new TextEncoder().encode(text).length;

function assertJson(text: string, what: string): void {
  try {
    JSON.parse(text);
  } catch {
    throw new SyncRejected("invalid-json", `${what} is not valid JSON.`);
  }
}

/** Build the model over a store. */
export function createSyncModel(store: SyncStore, limits: SyncLimits = DEFAULT_LIMITS): SyncModel {
  return {
    async create(content) {
      if (bytes(content) > limits.maxSnapshotBytes)
        throw new SyncRejected("too-large", "The document is too large.");
      assertJson(content, "The document");
      // Idempotent: racing creators all call this; the first wins and later calls are no-ops (ids are decided once).
      if ((await store.getSnapshot()) === null) await store.insertSnapshot(content);
    },
    getSnapshot: () => store.getSnapshot(),
    async submitSnapshot(version, content) {
      if (bytes(content) > limits.maxSnapshotBytes)
        throw new SyncRejected("too-large", "The snapshot is too large.");
      assertJson(content, "The snapshot");
      const [current, latest] = await Promise.all([store.getSnapshot(), store.latestVersion()]);
      // A snapshot may only move forward and never describe a version the log has not reached (a lying client).
      if (!current || version <= current.version || version > latest) return;
      await store.putSnapshot(version, content);
    },
    async getSteps(version) {
      const rows = await store.readSteps(Math.max(0, Math.floor(version)));
      return { steps: rows.map((r) => r.step), clientIds: rows.map((r) => r.clientId) };
    },
    async submitSteps(version, steps, clientId) {
      if (steps.length === 0) return { status: "synced" };
      if (steps.length > limits.maxStepsPerSubmit)
        throw new SyncRejected("too-many-steps", "Too many steps in one submission.");
      if (clientId.length === 0 || clientId.length > 64)
        throw new SyncRejected("bad-client", "Invalid client id.");
      for (const step of steps) {
        if (bytes(step) > limits.maxStepBytes)
          throw new SyncRejected("too-large", "A step is too large.");
        assertJson(step, "A step");
      }
      const latest = await store.latestVersion();
      // The one rule OT needs: append only on top of the head. Anything else is stale; the client pulls and rebases.
      if (version !== latest) return { status: "needs-rebase" };
      await store.appendSteps(latest, steps, clientId);
      return { status: "synced" };
    },
    latestVersion: () => store.latestVersion(),
  };
}

/** An in-memory {@link SyncStore} (tests, local demos). One instance = one document. */
export function memorySyncStore(): SyncStore & {
  readonly log: readonly { step: string; clientId: string }[];
} {
  let snapshot: { content: string; version: number } | null = null;
  const log: { step: string; clientId: string }[] = [];
  return {
    log,
    async getSnapshot() {
      return snapshot;
    },
    async insertSnapshot(content) {
      snapshot ??= { content, version: 0 };
    },
    async putSnapshot(version, content) {
      snapshot = { content, version };
    },
    async latestVersion() {
      return log.length;
    },
    async readSteps(from) {
      return log.slice(from);
    },
    async appendSteps(latest, steps, clientId) {
      if (latest !== log.length) throw new Error("append on a stale head");
      for (const step of steps) log.push({ step, clientId });
    },
  };
}
