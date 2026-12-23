import {
  Decoration,
  DecorationSet,
  KernelExtensionBuilder,
  Plugin,
  PluginKey,
} from "../../kernel/index.ts";
import { locateBlocks } from "../../presence/stable-range.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Names a host may flag blocks with (each renders `data-flag-<name>`; styled in `@muharrir/styles`). */
export const FLAG_NAMES = ["ai-pending", "ai-active", "highlight"] as const;
/** One flag name. */
export type FlagName = (typeof FLAG_NAMES)[number];

/** Transaction meta: `{ name, ids }` replaces the blocks carrying that flag. */
export const FLAGS_META = "muharrir:flags";

/** Plugin key (state: flag → block ids). */
export const flagsKey: PluginKey<FlagState> = new PluginKey("muharrirFlags");

/** Flagged block ids per flag, plus the decorations that draw them. */
export interface FlagState {
  readonly ids: ReadonlyMap<FlagName, readonly string[]>;
  readonly decorations: DecorationSet;
}

const EMPTY: FlagState = { ids: new Map(), decorations: DecorationSet.empty };

/**
 * Transient block markers (decorations, never document content): the AI review cards highlight the blocks they would
 * change (`data-flag-ai-pending`), the agent's "cursor" marks the block it is editing (`data-flag-ai-active`).
 * Positions are re-resolved from block ids when the flags change and mapped through edits otherwise.
 */
export const flags: FeatureDefinition<"flags"> = /* @__PURE__ */ defineFeature({
  id: "flags",
  group: "system",
  extensions: () => [
    KernelExtensionBuilder.create({
      name: "muharrirFlags",
      addProseMirrorPlugins() {
        return [
          new Plugin<FlagState>({
            key: flagsKey,
            state: {
              init: () => EMPTY,
              apply(tr, value, _old, state) {
                const meta = tr.getMeta(FLAGS_META) as
                  | { name: FlagName; ids: readonly string[] }
                  | undefined;
                if (!meta) {
                  return tr.docChanged
                    ? { ids: value.ids, decorations: value.decorations.map(tr.mapping, tr.doc) }
                    : value;
                }
                const ids = new Map(value.ids);
                if (meta.ids.length === 0) ids.delete(meta.name);
                else ids.set(meta.name, meta.ids);
                const wanted = new Set([...ids.values()].flat());
                const located = locateBlocks(state.doc, wanted);
                const decorations: Decoration[] = [];
                for (const [name, list] of ids)
                  for (const id of list) {
                    const at = located.get(id);
                    if (at)
                      decorations.push(
                        Decoration.node(at.pos, at.pos + at.size, { [`data-flag-${name}`]: "" }),
                      );
                  }
                return { ids, decorations: DecorationSet.create(state.doc, decorations) };
              },
            },
            props: { decorations: (state) => flagsKey.getState(state)?.decorations ?? null },
          }),
        ];
      },
    }),
  ],
});
