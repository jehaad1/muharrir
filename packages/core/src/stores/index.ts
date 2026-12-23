export type { ChunkedStoreOptions } from "./chunked.ts";
export { chunkedDocumentStore } from "./chunked.ts";
export type {
  ChannelLike,
  LockManagerLike,
  WriterElection,
  WriterElectionOptions,
} from "./election.ts";
export { createWriterElection } from "./election.ts";
export { hashJSON, hashString } from "./hash.ts";
export type { IndexedDbOptions } from "./indexeddb.ts";
export { indexedDbKeyValue } from "./indexeddb.ts";
export type { LeaderDocumentStore, LeaderStoreOptions } from "./leader-store.ts";
export { leaderDocumentStore } from "./leader-store.ts";
export { memoryDocumentStore, memoryKeyValue } from "./memory.ts";
export type { MergeConflict, MergeConflictKind, MergeOptions, MergeResult } from "./merge.ts";
export { mergeDocuments } from "./merge.ts";
export type {
  ReconcilableEditor,
  ReconcileRemoteOptions,
  ReconcileRemoteResult,
} from "./reconcile-editor.ts";
export { reconcileRemote } from "./reconcile-editor.ts";
export type { ScratchStore, StoreRegistry } from "./scratch.ts";
export { createScratchStore, createStoreRegistry } from "./scratch.ts";
export type { Slice, SliceDefinition, SliceStore } from "./slices.ts";
export { createSliceStore } from "./slices.ts";
export type * from "./types.ts";
export type { SaveMismatch, VerifiedStoreOptions } from "./verify.ts";
export { verifiedDocumentStore } from "./verify.ts";
export type { StorageLike } from "./web-storage.ts";
export { assertStorage, webStorageKeyValue } from "./web-storage.ts";
export type { KeyProvider } from "./wrap.ts";
export { composeDocumentStores, encrypted, mirrorStores, namespaced } from "./wrap.ts";
