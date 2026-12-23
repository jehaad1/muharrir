import type { ChangeSource } from "../events/types.ts";
import { isYSync } from "../internal/transactions.ts";
import { SOURCE_META } from "./mode-guard.ts";

/** Top-level block count above which large-document mode switches on. */
export const LARGE_DOC_BLOCKS: number = 5000;

/** Where a transaction came from (explicit meta first, then history/paste/drop heuristics). */
export function sourceOf(tr: { getMeta(key: string): unknown }): ChangeSource {
  const explicit = tr.getMeta(SOURCE_META);
  if (typeof explicit === "string") return explicit as ChangeSource; // as-ok: set only by Muharrir code
  if (isYSync(tr)) return "remote";
  const history = tr.getMeta("history$") as { redo?: boolean } | undefined;
  if (history) return history.redo ? "redo" : "undo";
  if (tr.getMeta("paste") === true) return "paste";
  if (tr.getMeta("uiEvent") === "drop") return "drop";
  return "local";
}
