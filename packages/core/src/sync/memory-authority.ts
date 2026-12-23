import type { JSONObject } from "../internal/json.ts";
import type { Schema } from "../kernel/index.ts";
import { type ProseNode, Step } from "../kernel/index.ts";
import type { OtTransport } from "./ot-client.ts";

/** An in-memory OT authority: the reference for the Convex/your-server implementation and the fuzz-test server. */
export interface MemoryAuthority extends OtTransport {
  /** The authoritative document (JSON). */
  json(): JSONObject;
  /** Number of committed steps (the version). */
  version(): number;
  /** Who wrote each step. */
  readonly clientIds: readonly string[];
}

/**
 * Create the authority. Submitted steps are validated by APPLYING them to the authoritative document (a step that does
 * not apply, or a client that is behind, is rejected — the client pulls and rebases). This is the whole server-side
 * contract: a linear log keyed by version.
 */
export function createMemoryAuthority(schema: Schema, doc: JSONObject): MemoryAuthority {
  let current: ProseNode = schema.nodeFromJSON(doc);
  const log: JSONObject[] = [];
  const authors: string[] = [];
  const listeners = new Set<() => void>();
  return {
    clientIds: authors,
    json: () => current.toJSON() as JSONObject, // as-ok: node JSON
    version: () => log.length,
    async load() {
      return { doc: current.toJSON() as JSONObject, version: log.length }; // as-ok: node JSON
    },
    async submit(version, steps, clientId) {
      if (version !== log.length) return { accepted: false };
      let next = current;
      const applied: JSONObject[] = [];
      for (const raw of steps) {
        const result = Step.fromJSON(schema, raw).apply(next);
        if (result.failed || !result.doc) return { accepted: false };
        next = result.doc;
        applied.push(raw);
      }
      current = next;
      for (const s of applied) {
        log.push(s);
        authors.push(clientId);
      }
      for (const l of [...listeners]) l();
      return { accepted: true };
    },
    async pull(version) {
      return { steps: log.slice(version), clientIds: authors.slice(version) };
    },
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}
