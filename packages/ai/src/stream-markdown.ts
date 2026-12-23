import type { JSONObject } from "@muharrir/core";

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Close what a half-written Markdown text leaves open, FOR PREVIEW ONLY (the committed text is never altered). */
export function autoClose(text: string): string {
  const lines = text.split("\n");
  let fence: string | null = null;
  let blockStart = 0; // first line of the last block outside a fence
  lines.forEach((line, i) => {
    const m = FENCE.exec(line);
    if (fence) {
      if (m?.[1] && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1])
        fence = null;
      return;
    }
    if (m?.[1]) {
      fence = m[1];
      blockStart = i;
    } else if (line.trim() === "") blockStart = i + 1;
  });
  if (fence) return `${text}${text.endsWith("\n") ? "" : "\n"}${fence}`;

  const tail = lines.slice(blockStart).join("\n");
  if (tail.trim() === "") return text;
  // Inline markers are counted per block on the text without list/quote prefixes and without code spans.
  const plain = tail
    .split("\n")
    .map((l) => l.replace(/^\s*(?:>\s*)*(?:[*+-]|\d+[.)])\s+/, "").replace(/^\s*>\s*/, ""))
    .join("\n");
  let close = "";
  const ticks = (plain.match(/`/g) ?? []).length;
  if (ticks % 2 === 1) close += "`";
  const noCode = plain.replace(/`[^`]*`?/g, "");
  if (((noCode.match(/~~/g) ?? []).length & 1) === 1) close += "~~";
  const strong = (noCode.match(/\*\*/g) ?? []).length;
  if (strong % 2 === 1) close += "**";
  // A `*` between spaces ("2 * 3") is arithmetic or a bullet, not emphasis.
  const single = (noCode.replace(/\*\*/g, "").match(/(?<!\s)\*|\*(?!\s)/g) ?? []).length;
  if (single % 2 === 1) close += "*";
  const under = (noCode.match(/(?<![\p{L}\p{N}_])_(?=\S)|(?<=\S)_(?![\p{L}\p{N}_])/gu) ?? [])
    .length;
  if (under % 2 === 1) close += "_";
  // A half-typed link/image target: finish it so the text shows as a link, not as `[a](http`.
  if (/\]\([^)\s]*$/.test(noCode)) close += ")";
  return text + close;
}

/** Snapshot of a streaming Markdown preview. */
export interface PreviewState {
  /** Everything received so far (the text that will be committed). */
  readonly text: string;
  /** Preview blocks (auto-closed). Ids are not stable across frames: compare by content. */
  readonly blocks: readonly JSONObject[];
  /** Blocks `[0, stable)` will not change any more in typical documents: render them once. */
  readonly stable: number;
}

/** Options of {@link createMarkdownPreview}. */
export interface MarkdownPreviewOptions {
  /** Markdown → top-level blocks (use the editor's engine: `engine.load(md, "markdown").json.content`). */
  readonly parse: (markdown: string) => readonly JSONObject[];
}

/**
 * Incremental Markdown preview. The preview is a pure function of the accumulated text, so any chunking of the same
 * stream yields the same blocks (no flicker from arrival order); `finish()` parses the exact text without auto-closing,
 * i.e. precisely what a one-shot import would produce. Never throws: a parse failure keeps the previous frame.
 */
export function createMarkdownPreview(options: MarkdownPreviewOptions): {
  push(delta: string): PreviewState;
  state(): PreviewState;
  finish(): readonly JSONObject[];
} {
  let text = "";
  let current: PreviewState = { text: "", blocks: [], stable: 0 };
  const compute = (): PreviewState => {
    try {
      const blocks = options.parse(autoClose(text));
      const closed = /\n[ \t]*\n$/.test(text) && autoClose(text) === text;
      return { text, blocks, stable: closed ? blocks.length : Math.max(0, blocks.length - 1) };
    } catch {
      return { ...current, text };
    }
  };
  return {
    push(delta) {
      text += delta;
      current = compute();
      return current;
    },
    state: () => current,
    finish: () => options.parse(text),
  };
}
