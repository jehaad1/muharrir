import type { BehaviorOptions } from "../features/behaviors/index.ts";
import type { BlockquoteAttrs } from "../features/blockquote/index.ts";
import type { CalloutAttrs } from "../features/callout/index.ts";
import type { CodeBlockAttrs } from "../features/code-block/index.ts";
import type { ColumnAttrs, ColumnsAttrs } from "../features/columns/index.ts";
import type { CommentMarkAttrs } from "../features/comment/index.ts";
import type { DatabaseAttrs, DatabaseOptions } from "../features/database/index.ts";
import type { DividerAttrs } from "../features/divider/index.ts";
import type { DocAttrs, DocOptions } from "../features/doc/index.ts";
import type { DueAttrs, DueOptions } from "../features/due/index.ts";
import type { BookmarkAttrs, EmbedAttrs, EmbedOptions } from "../features/embed/index.ts";
import type { HeadingAttrs, HeadingOptions } from "../features/heading/index.ts";
import type { HistoryOptions } from "../features/history/index.ts";
import type {
  DateAttrs,
  DateOptions,
  EmojiAttrs,
  EmojiOptions,
  MentionAttrs,
} from "../features/inline/index.ts";
import type { IslandOptions, IslandStoredAttrs } from "../features/island/index.ts";
import type { LinkAttrs, LinkOptions } from "../features/link/index.ts";
import type {
  ListAttrs,
  ListItemAttrs,
  OrderedListAttrs,
  TaskItemAttrs,
  TaskListOptions,
} from "../features/lists/index.ts";
import type { HighlightAttrs } from "../features/marks/code-highlight.ts";
import type { MathBlockAttrs, MathInlineAttrs, MathOptions } from "../features/math/index.ts";
import type {
  AudioAttrs,
  FileAttrs,
  ImageAttrs,
  MediaOptions,
  VideoAttrs,
} from "../features/media/index.ts";
import type { NoteLinkAttrs, NoteLinkOptions } from "../features/note-link/index.ts";
import type { PageBreakAttrs } from "../features/page-break/index.ts";
import type { ParagraphAttrs } from "../features/paragraph/index.ts";
import type { PlaceholderOptions } from "../features/placeholder/index.ts";
import type { TableAttrs, TableCellAttrs, TableOptions } from "../features/table/index.ts";
import type { TagAttrs, TagOptions } from "../features/tag/index.ts";
import type {
  FontFamilyAttrs,
  FontFamilyOptions,
  FontSizeAttrs,
  FontSizeOptions,
  TextColorAttrs,
} from "../features/text-style/index.ts";
import type { TocAttrs } from "../features/toc/index.ts";
import type { ToggleAttrs, ToggleOptions } from "../features/toggle/index.ts";

/** Options of built-in features (merged into `FeatureOptionsMap`). */
export interface BuiltinFeatureOptions {
  doc: DocOptions;
  paragraph: Record<string, never>;
  blockIds: Record<string, never>;
  blockAttrs: Record<string, never>;
  uploads: Record<string, never>;
  hardBreak: Record<string, never>;
  heading: HeadingOptions;
  blockquote: Record<string, never>;
  divider: Record<string, never>;
  codeBlock: Record<string, never>;
  listItem: Record<string, never>;
  bulletList: Record<string, never>;
  orderedList: Record<string, never>;
  taskList: TaskListOptions;
  bold: Record<string, never>;
  italic: Record<string, never>;
  underline: Record<string, never>;
  strike: Record<string, never>;
  subscript: Record<string, never>;
  superscript: Record<string, never>;
  code: Record<string, never>;
  highlight: Record<string, never>;
  textColor: Record<string, never>;
  fontSize: FontSizeOptions;
  fontFamily: FontFamilyOptions;
  link: LinkOptions;
  comment: Record<string, never>;
  ghost: Record<string, never>;
  flags: Record<string, never>;
  history: HistoryOptions;
  placeholder: PlaceholderOptions;
  behaviors: BehaviorOptions;
  callout: Record<string, never>;
  toggle: ToggleOptions;
  columns: Record<string, never>;
  pageBreak: Record<string, never>;
  island: IslandOptions;
  database: DatabaseOptions;
  table: TableOptions;
  image: MediaOptions;
  video: MediaOptions;
  audio: MediaOptions;
  file: MediaOptions;
  embed: EmbedOptions;
  bookmark: Record<string, never>;
  mention: Record<string, never>;
  date: DateOptions;
  emoji: EmojiOptions;
  noteLink: NoteLinkOptions;
  tag: TagOptions;
  due: DueOptions;
  math: MathOptions;
  toc: Record<string, never>;
}

/** Node attributes of built-in nodes (merged into `NodeAttrsMap`). */
export interface BuiltinNodeAttrs {
  doc: DocAttrs;
  paragraph: ParagraphAttrs;
  heading: HeadingAttrs;
  blockquote: BlockquoteAttrs;
  divider: DividerAttrs;
  codeBlock: CodeBlockAttrs;
  bulletList: ListAttrs;
  orderedList: OrderedListAttrs;
  taskList: ListAttrs;
  listItem: ListItemAttrs;
  taskItem: TaskItemAttrs;
  callout: CalloutAttrs;
  toggle: ToggleAttrs;
  columns: ColumnsAttrs;
  column: ColumnAttrs;
  pageBreak: PageBreakAttrs;
  island: IslandStoredAttrs;
  database: DatabaseAttrs;
  table: TableAttrs;
  image: ImageAttrs;
  video: VideoAttrs;
  audio: AudioAttrs;
  file: FileAttrs;
  embed: EmbedAttrs;
  bookmark: BookmarkAttrs;
  mention: MentionAttrs;
  date: DateAttrs;
  emoji: EmojiAttrs;
  noteLink: NoteLinkAttrs;
  tableRow: Record<string, never>;
  tableCell: TableCellAttrs;
  tableHeader: TableCellAttrs;
  mathBlock: MathBlockAttrs;
  mathInline: MathInlineAttrs;
  toc: TocAttrs;
}

/** Mark attributes of built-in marks (merged into `MarkAttrsMap`). */
export interface BuiltinMarkAttrs {
  link: LinkAttrs;
  comment: CommentMarkAttrs;
  highlight: HighlightAttrs;
  textColor: TextColorAttrs;
  fontSize: FontSizeAttrs;
  fontFamily: FontFamilyAttrs;
  tag: TagAttrs;
  due: DueAttrs;
}
