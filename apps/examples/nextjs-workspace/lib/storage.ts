import type { JSONObject } from "@muharrir/core";
import { seedDoc } from "./seed";

/** A stored document (the editor's JSON is the source of truth). */
export interface StoredDoc {
  readonly id: string;
  readonly title: string;
  readonly json: JSONObject;
  readonly updatedAt: number;
}

const KEY = "muharrir-workspace-v1";

/** Load documents from localStorage (never throws; falls back to the seed document). */
export function loadDocs(): StoredDoc[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as StoredDoc[];
  } catch {
    /* corrupted or blocked storage: start fresh */
  }
  return [{ id: "welcome", title: "Welcome", json: seedDoc(), updatedAt: Date.now() }];
}

/** Persist documents (best effort). */
export function saveDocs(docs: readonly StoredDoc[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(docs));
  } catch {
    /* quota or private mode: the in-memory copy still works */
  }
}
