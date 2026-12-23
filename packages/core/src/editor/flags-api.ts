import { FLAG_NAMES, FLAGS_META, type FlagName, flagsKey } from "../features/flags/index.ts";
import type { Kernel } from "../kernel/index.ts";

/** `editor.flags`: transient highlights on blocks, by id. */
export interface FlagsApi {
  /** Flag exactly these blocks with `name` (an empty list clears it). Unknown ids are ignored. */
  set(name: FlagName, ids: readonly string[]): void;
  clear(name?: FlagName): void;
  /** Block ids currently flagged. */
  get(name: FlagName): readonly string[];
}

/** Build `editor.flags`. */
export function createFlagsApi(kernel: () => Kernel | null): FlagsApi {
  const live = (): Kernel | null => {
    const k = kernel();
    return k && !k.isDestroyed ? k : null;
  };
  const set = (name: FlagName, ids: readonly string[]): void => {
    const k = live();
    if (!k || !FLAG_NAMES.includes(name) || !flagsKey.getState(k.state)) return;
    k.dispatch(
      k.state.tr
        .setMeta(FLAGS_META, { name, ids: [...new Set(ids)] })
        .setMeta("addToHistory", false),
    );
  };
  return {
    set,
    clear(name) {
      for (const n of name ? [name] : FLAG_NAMES) if (this.get(n).length > 0) set(n, []);
    },
    get(name) {
      const k = live();
      return (k && flagsKey.getState(k.state)?.ids.get(name)) || [];
    },
  };
}
