import { MuharrirError } from "../../internal/errors.ts";
import { normalizeKey } from "./normalize.ts";
import { BROWSER_RESERVED } from "./reserved.ts";

/** Resolution stage of a binding (`docs/internals/behaviors.md §1`): 3 modal context, 4 feature keymap, 5 atom/gap/block selection, 6 global. */
export type KeyStageId = 3 | 4 | 5 | 6;

/** One declared binding. */
export interface KeyBinding {
  readonly id: string;
  readonly keys: readonly string[];
  readonly description: string;
  readonly stage: KeyStageId;
  /** Node-type names (context stack) in which the binding applies; empty = everywhere. */
  readonly contexts?: readonly string[];
  readonly command?: string;
  /** Owning feature id. */
  readonly source: string;
}

/** A pair of bindings that cannot both win. */
export interface KeyConflict {
  readonly key: string;
  readonly a: KeyBinding;
  readonly b: KeyBinding;
}

/** The keymap registry: add / remove / override by id, conflict and reserved-key checks. */
export interface KeymapRegistry {
  add(binding: KeyBinding): void;
  remove(id: string): boolean;
  /** User/host override of an existing binding's keys (`prefs.shortcuts`). */
  override(id: string, keys: readonly string[]): void;
  get(id: string): KeyBinding | undefined;
  list(): readonly KeyBinding[];
  /** Bindings matching a normalized key, ordered by specificity (contexts first). */
  lookup(key: string): readonly KeyBinding[];
  conflicts(): readonly KeyConflict[];
  /** Bindings that use browser-reserved shortcuts. */
  reserved(): readonly { binding: KeyBinding; key: string }[];
  readonly isMac: boolean;
}

/** Create a registry for a platform. */
export function createKeymapRegistry(isMac: boolean): KeymapRegistry {
  const bindings = new Map<string, KeyBinding>();
  const norm = (spec: string): string => normalizeKey(spec, isMac);
  const reservedSet = new Set(BROWSER_RESERVED.map(norm));
  const overlap = (a: KeyBinding, b: KeyBinding): boolean => {
    const ca = a.contexts ?? [];
    const cb = b.contexts ?? [];
    // A binding with contexts is MORE SPECIFIC than one without and wins inside them (explainKey ranks by context
    // depth): only equally specific bindings conflict.
    return ca.length === 0 && cb.length === 0 ? true : ca.some((c) => cb.includes(c));
  };
  const registry: KeymapRegistry = {
    isMac,
    add(binding) {
      if (bindings.has(binding.id))
        throw new MuharrirError("E_INVALID_ARGUMENT", `Duplicate key binding id "${binding.id}".`);
      bindings.set(binding.id, binding);
    },
    remove: (id) => bindings.delete(id),
    override(id, keys) {
      const prev = bindings.get(id);
      if (!prev) throw new MuharrirError("E_NOT_FOUND", `Unknown key binding "${id}".`);
      bindings.set(id, { ...prev, keys });
    },
    get: (id) => bindings.get(id),
    list: () => [...bindings.values()],
    lookup(key) {
      return [...bindings.values()]
        .filter((b) => b.keys.some((k) => norm(k) === key))
        .sort((a, b) => a.stage - b.stage || (b.contexts?.length ?? 0) - (a.contexts?.length ?? 0));
    },
    conflicts() {
      const out: KeyConflict[] = [];
      const byKey = new Map<string, KeyBinding[]>();
      for (const b of bindings.values()) {
        for (const k of b.keys) {
          const key = norm(k);
          const list = byKey.get(key) ?? [];
          list.push(b);
          byKey.set(key, list);
        }
      }
      for (const [key, list] of byKey) {
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i];
            const b = list[j];
            if (a && b && a.id !== b.id && a.stage === b.stage && overlap(a, b))
              out.push({ key, a, b });
          }
        }
      }
      return out;
    },
    reserved() {
      const out: { binding: KeyBinding; key: string }[] = [];
      for (const b of bindings.values())
        for (const k of b.keys)
          if (reservedSet.has(norm(k))) out.push({ binding: b, key: norm(k) });
      return out;
    },
  };
  return registry;
}
