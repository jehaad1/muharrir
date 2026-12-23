import type { MuharrirEditor } from "../editor/types.ts";
import { isRecord, type JSONObject } from "../internal/json.ts";
import { countGraphemes, countWords } from "../io/stats.ts";
import type { ChatLimits, ChatOver } from "./types.ts";

/** Counters and limit flags of the current content. */
export interface Measure {
  readonly empty: boolean;
  readonly over: ChatOver;
  readonly nearLimit: boolean;
  /** Computed on first read: a composer without limits never pays for counting on the keystroke path. */
  counts(): { readonly characters: number; readonly words: number; readonly mentions: number };
}

/** Structured mention refs of a document, in order. */
export function mentionsOf(json: JSONObject): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = [];
  const walk = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (node["type"] === "mention" && isRecord(node["attrs"])) {
      const { id, label } = node["attrs"];
      if (typeof id === "string") out.push({ id, label: typeof label === "string" ? label : id });
    }
    if (Array.isArray(node["content"])) for (const child of node["content"]) walk(child);
  };
  walk(json);
  return out;
}

/**
 * Measure the composer. Emptiness is O(1); characters (grapheme clusters — an emoji family is one), words by `Intl.Segmenter`
 * and mentions are computed only when something reads them or a limit needs them.
 */
export function measure(editor: MuharrirEditor, limits: ChatLimits, attachments: number): Measure {
  let memo: { characters: number; words: number; mentions: number } | null = null;
  const counts = (): { characters: number; words: number; mentions: number } => {
    if (memo) return memo;
    const text = editor.getText();
    memo = {
      characters: countGraphemes(text),
      words: countWords(text, editor.locale),
      mentions: mentionsOf(editor.getJSON()).length,
    };
    return memo;
  };
  const exceeds = (used: () => number, max: number | undefined): boolean =>
    max !== undefined && used() > max;
  const near = (used: () => number, max: number | undefined): boolean =>
    max !== undefined && max > 0 && used() >= max * 0.9;
  const characters = (): number => counts().characters;
  const words = (): number => counts().words;
  const mentions = (): number => counts().mentions;
  const count = (): number => attachments;
  return {
    // O(1) for the pristine editor; a message is small, so the whitespace-only check (a text pass) is acceptable.
    empty:
      editor.isEmpty() ||
      (editor.getText().trim() === "" && mentionsOf(editor.getJSON()).length === 0),
    over: {
      characters: exceeds(characters, limits.characters),
      words: exceeds(words, limits.words),
      mentions: exceeds(mentions, limits.mentions),
      attachments: exceeds(count, limits.attachments),
    },
    nearLimit:
      near(characters, limits.characters) ||
      near(words, limits.words) ||
      near(mentions, limits.mentions) ||
      near(count, limits.attachments),
    counts,
  };
}
