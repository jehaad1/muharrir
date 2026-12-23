import type { AnyFeature } from "../registry/types.ts";
import { behaviors } from "./behaviors/index.ts";
import { blockAttrs } from "./block-attrs/index.ts";
import { blockIds } from "./block-ids/index.ts";
import { blockquote } from "./blockquote/index.ts";
import { callout } from "./callout/index.ts";
import { codeBlock } from "./code-block/index.ts";
import { columns } from "./columns/index.ts";
import { comment } from "./comment/index.ts";
import { database } from "./database/index.ts";
import { divider } from "./divider/index.ts";
import { doc } from "./doc/index.ts";
import { due } from "./due/index.ts";
import { bookmark, embed } from "./embed/index.ts";
import { flags } from "./flags/index.ts";
import { ghost } from "./ghost/index.ts";
import { hardBreak } from "./hard-break/index.ts";
import { heading } from "./heading/index.ts";
import { historyFeature } from "./history/index.ts";
import { date, emoji, mention } from "./inline/index.ts";
import { island } from "./island/index.ts";
import { link } from "./link/index.ts";
import { bulletList, listItem, orderedList, taskList } from "./lists/index.ts";
import {
  bold,
  code,
  highlight,
  italic,
  strike,
  subscript,
  superscript,
  underline,
} from "./marks/index.ts";
import { math } from "./math/index.ts";
import { audio, file, image, video } from "./media/index.ts";
import { noteLink } from "./note-link/index.ts";
import { pageBreak } from "./page-break/index.ts";
import { paragraph } from "./paragraph/index.ts";
import { placeholder } from "./placeholder/index.ts";
import { table } from "./table/index.ts";
import { tag } from "./tag/index.ts";
import { fontFamily, fontSize, textColor } from "./text-style/index.ts";
import { toc } from "./toc/index.ts";
import { toggle } from "./toggle/index.ts";

/** Every built-in feature, in a stable order. */
export const builtinFeatureList: readonly AnyFeature[] = [
  doc,
  paragraph,
  blockIds,
  blockAttrs,
  flags,
  hardBreak,
  heading,
  blockquote,
  divider,
  codeBlock,
  listItem,
  bulletList,
  orderedList,
  taskList,
  bold,
  italic,
  underline,
  strike,
  subscript,
  superscript,
  code,
  highlight,
  textColor,
  fontSize,
  fontFamily,
  link,
  comment,
  ghost,
  historyFeature,
  placeholder,
  behaviors,
  callout,
  toggle,
  columns,
  pageBreak,
  island,
  table,
  image,
  video,
  audio,
  file,
  embed,
  bookmark,
  mention,
  date,
  emoji,
  noteLink,
  tag,
  due,
  math,
  toc,
  database,
] as unknown as readonly AnyFeature[]; // as-ok: option types are erased in the catalogue

export { SYSTEM_FEATURE_DEFS, SYSTEM_FEATURES } from "./system.ts";

export {
  audio,
  behaviors,
  blockAttrs,
  blockIds,
  blockquote,
  bold,
  bookmark,
  bulletList,
  callout,
  code,
  codeBlock,
  columns,
  comment,
  database,
  date,
  divider,
  doc,
  due,
  file,
  flags,
  fontFamily,
  fontSize,
  ghost,
  hardBreak,
  heading,
  highlight,
  historyFeature,
  image,
  island,
  italic,
  link,
  listItem,
  math,
  mention,
  noteLink,
  orderedList,
  pageBreak,
  paragraph,
  placeholder,
  strike,
  subscript,
  superscript,
  table,
  tag,
  taskList,
  textColor,
  toc,
  toggle,
  underline,
  video,
};
