import { Plugin, PluginKey } from "../../kernel/index.ts";

/** What the previous expansion steps selected, so contracting reverses them exactly (`docs/internals/behaviors.md §2.1`). */
export type Stack = readonly Readonly<Record<string, unknown>>[];
/** The empty history. */
// module-state-ok: shared empty list, never mutated
export const EMPTY: Stack = [];
/** Plugin key of the expansion history. */
export const expandKey: PluginKey<Stack> = new PluginKey<Stack>("muharrirExpandSelection");

/** Keeps the selections an expansion replaced; any other selection or document change forgets them. */
export function expandSelectionPlugin(): Plugin<Stack> {
  return new Plugin<Stack>({
    key: expandKey,
    state: {
      init: () => EMPTY,
      apply(tr, stack) {
        const next = tr.getMeta(expandKey) as Stack | undefined; // as-ok: only this module sets the meta
        if (next) return next;
        return tr.docChanged || tr.selectionSet ? EMPTY : stack;
      },
    },
  });
}
