/** Package version marker (kept in sync by Changesets). */
export const VERSION: string = "1.1.0";

export {
  type ConvexSyncApi,
  type ConvexSyncOptions,
  convexSync,
  createConvexTransport,
  EMPTY_MUHARRIR_DOC,
} from "./convex.ts";
export {
  type YjsPersistence,
  type YjsStorePersistenceOptions,
  yjsStorePersistence,
} from "./persistence.ts";
export { colorFor, yjsPresence } from "./presence.ts";
export {
  type PresenceRecord,
  type PresenceTransport,
  type TransportPresenceOptions,
  transportPresence,
} from "./presence-transport.ts";
export { type YjsSync, type YjsSyncOptions, type YProviderLike, yjsSync } from "./yjs.ts";
