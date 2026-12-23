import { behaviors } from "./features/behaviors/index.ts";
import { blockquote } from "./features/blockquote/index.ts";
import { callout } from "./features/callout/index.ts";
import { codeBlock } from "./features/code-block/index.ts";
import { divider } from "./features/divider/index.ts";
import { bookmark, embed } from "./features/embed/index.ts";
import { ghost } from "./features/ghost/index.ts";
import { hardBreak } from "./features/hard-break/index.ts";
import { heading } from "./features/heading/index.ts";
import { historyFeature } from "./features/history/index.ts";
import { emoji, mention } from "./features/inline/index.ts";
import { link } from "./features/link/index.ts";
import { bulletList, listItem, orderedList, taskList } from "./features/lists/index.ts";
import {
  bold,
  code,
  highlight,
  italic,
  strike,
  subscript,
  superscript,
  underline,
} from "./features/marks/index.ts";
import { math } from "./features/math/index.ts";
import { image, video } from "./features/media/index.ts";
import { placeholder } from "./features/placeholder/index.ts";
import { textColor } from "./features/text-style/index.ts";
import type { PresetName } from "./registry/presets.ts";
import type { AnyFeature } from "./registry/types.ts";

/** A ready-made footprint: the preset to run and the features it may use. Spread it into `createEditor`. */
export interface Profile {
  readonly preset: PresetName;
  readonly catalogue: readonly AnyFeature[];
}

/** Concatenate feature groups (no spread syntax: a spread of an array can run an iterator, so bundlers keep it). */
const features = (...groups: readonly (readonly unknown[])[]): readonly AnyFeature[] =>
  groups.flat() as readonly AnyFeature[]; // as-ok: option types are erased in the catalogue

const MARKS = [
  bold,
  italic,
  underline,
  strike,
  code,
  link,
  hardBreak,
  historyFeature,
  placeholder,
  behaviors,
];
const LISTS = [listItem, bulletList, orderedList];

/** One line of formatted text (labels, titles). */
export const inline: Profile = {
  preset: "inline",
  catalogue: /* @__PURE__ */ features([
    bold,
    italic,
    underline,
    strike,
    code,
    link,
    historyFeature,
    placeholder,
    behaviors,
  ]),
};
/** Marks only. */
export const mini: Profile = { preset: "mini", catalogue: /* @__PURE__ */ features(MARKS) };
/** Message composer: marks, quotes, lists, code, mentions, emoji. */
export const chat: Profile = {
  preset: "chat",
  catalogue: /* @__PURE__ */ features(MARKS, LISTS, [blockquote, codeBlock, mention, emoji]),
};
/** Comments: chat plus task lists and highlight. */
export const comment: Profile = {
  preset: "comment",
  catalogue: /* @__PURE__ */ features(MARKS, LISTS, [
    blockquote,
    taskList,
    codeBlock,
    highlight,
    mention,
    emoji,
  ]),
};
/** Long-form text without tables, databases or nested blocks. */
export const article: Profile = {
  preset: "article",
  catalogue: /* @__PURE__ */ features(MARKS, LISTS, [
    heading,
    blockquote,
    divider,
    taskList,
    codeBlock,
    highlight,
    textColor,
    subscript,
    superscript,
    callout,
    math,
    image,
    video,
    embed,
    bookmark,
    emoji,
    ghost,
  ]),
};
