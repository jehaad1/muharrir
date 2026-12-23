import type { LocaleDefinition } from "../i18n/index.ts";
import type { Translator } from "../i18n/translator.ts";
import type { ProseNode } from "../kernel/index.ts";
import { LARGE_DOC_BLOCKS } from "./change-source.ts";
import type { GuardState } from "./mode-guard.ts";
import type { EditorOptions } from "./types.ts";

/** Inputs of {@link createViewAttributes}. */
export interface ViewAttributeInputs {
  readonly options: EditorOptions;
  readonly guard: GuardState;
  readonly t: Translator;
  readonly locale: LocaleDefinition;
}

/** The contenteditable's attributes (re-evaluated on every view update) plus the resolved base direction. */
export function createViewAttributes(
  i: ViewAttributeInputs,
): ((state: { doc: ProseNode }) => Record<string, string>) & { readonly baseDir: "ltr" | "rtl" } {
  const { options, guard, t, locale } = i;
  const baseDir: "ltr" | "rtl" =
    options.dir === "ltr" || options.dir === "rtl" ? options.dir : locale.dir;
  const dirOf = (docDir: unknown): "ltr" | "rtl" =>
    docDir === "ltr" || docDir === "rtl" ? docDir : baseDir;
  const attributes = (state: { doc: ProseNode }): Record<string, string> => ({
    ...(options.attributes ?? {}),
    class: ["muharrir-prose", options.attributes?.["class"]].filter(Boolean).join(" "),
    role: "textbox",
    "aria-multiline": "true",
    "aria-label": options.ariaLabel ?? t.t("editor.label"),
    "aria-readonly": String(guard.mode === "readOnly" || guard.mode === "locked"),
    "data-muharrir-mode": guard.mode,
    // Large-document mode (docs/internals/performance.md §3.1): above this many top-level blocks, blocks are laid out in isolation.
    ...(state.doc.childCount > LARGE_DOC_BLOCKS ? { "data-large": "" } : {}),
    dir: dirOf(state.doc.attrs["dir"]),
    lang: locale.id,
  });
  return Object.assign(attributes, { baseDir });
}
