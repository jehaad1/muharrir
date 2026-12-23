import {
  Decoration,
  DecorationSet,
  KernelExtensionBuilder,
  Plugin,
  PluginKey,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Placeholder options. */
export interface PlaceholderOptions {
  /** Shown when the document is empty. Empty string = the locale's default (`editor.placeholder`). */
  readonly text: string;
  /** Shown on the focused empty block of a non-empty document (e.g. “Press / for commands”). `null` = off. */
  readonly blockText: string | null;
  /** Hide the placeholder when the editor is read-only (default true). */
  readonly onlyWhenEditable: boolean;
}

const key = new PluginKey("muharrirPlaceholder");

/** Empty-state hints rendered as decorations (the document is never modified). */
export const placeholder: FeatureDefinition<"placeholder", PlaceholderOptions> =
  /* @__PURE__ */ defineFeature({
    id: "placeholder",
    group: "behavior",
    options: { text: "", blockText: null, onlyWhenEditable: true },
    extensions: (ctx) => [
      KernelExtensionBuilder.create({
        name: "muharrirPlaceholder",
        addProseMirrorPlugins() {
          const editor = this.editor;
          return [
            new Plugin({
              key,
              props: {
                decorations(state) {
                  if (ctx.options.onlyWhenEditable && !editor.isEditable) return null;
                  const { doc, selection } = state;
                  const emptyDoc =
                    doc.childCount === 1 &&
                    doc.firstChild?.isTextblock &&
                    doc.firstChild.content.size === 0;
                  if (emptyDoc && doc.firstChild) {
                    const text = ctx.options.text || ctx.t.t("editor.placeholder");
                    return DecorationSet.create(doc, [
                      Decoration.node(0, doc.firstChild.nodeSize, {
                        class: "is-editor-empty",
                        "data-placeholder": text,
                      }),
                    ]);
                  }
                  const { $from } = selection;
                  const decos: Decoration[] = [];
                  if (
                    ctx.options.blockText &&
                    selection.empty &&
                    $from.parent.isTextblock &&
                    $from.parent.content.size === 0 &&
                    $from.parent.type.name !== "toggleSummary"
                  ) {
                    decos.push(
                      Decoration.node($from.before(), $from.after(), {
                        class: "is-editor-empty",
                        "data-placeholder": ctx.options.blockText,
                      }),
                    );
                  }
                  return decos.length > 0 ? DecorationSet.create(doc, decos) : null;
                },
              },
            }),
          ];
        },
      }),
    ],
  });
