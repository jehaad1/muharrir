import { MuharrirError } from "../internal/errors.ts";
import {
  type EditorState,
  Fragment,
  type ProseMark,
  type ProseNode,
  type Schema,
  type Transaction,
} from "../kernel/index.ts";
import { type NodeEdit, rewriteNodes } from "../schema/rewrite.ts";
import { ATOM, blockText } from "./text-index.ts";
import type { Match, Replacement, ReplaceReport, SkipReason } from "./types.ts";

/** Expand `$&`, `$1`…`$9`, `$<name>`, `\n`, `\t`, `$$` (captures are substituted). */
export function expandTemplate(template: string, match: Match): string {
  let out = "";
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    const next = template[i + 1] ?? "";
    if (ch === "$") {
      if (next === "$") {
        out += "$";
        i++;
      } else if (next === "&") {
        out += match.text;
        i++;
      } else if (/[1-9]/.test(next)) {
        out += match.groups?.[Number(next) - 1] ?? "";
        i++;
      } else if (next === "<") {
        const end = template.indexOf(">", i + 2);
        if (end > 0) {
          out += match.namedGroups?.[template.slice(i + 2, end)] ?? "";
          i = end;
        } else out += "$";
      } else out += "$";
    } else if (ch === "\\" && next === "n") {
      out += "\n";
      i++;
    } else if (ch === "\\" && next === "t") {
      out += "\t";
      i++;
    } else out += ch;
  }
  return out;
}

/** ALL CAPS → upper-case; Capitalized → capitalize first letter; otherwise as typed (caseless scripts: no-op). */
export function applyCase(replacement: string, matched: string): string {
  const letters = matched.replace(/[^\p{L}]/gu, "");
  if (letters.length === 0 || letters === letters.toLowerCase()) return replacement;
  if (letters.length > 1 && letters === letters.toUpperCase()) return replacement.toUpperCase();
  const first = [...letters][0] ?? "";
  if (
    first !== first.toLowerCase() &&
    letters.slice(first.length) === letters.slice(first.length).toLowerCase()
  ) {
    const [head = "", ...rest] = [...replacement];
    return head.toUpperCase() + rest.join("");
  }
  return replacement;
}

function fragmentFor(schema: Schema, text: string, marks: readonly ProseMark[]): Fragment {
  const hardBreak = schema.nodes["hardBreak"];
  const parts = text.split("\n");
  const nodes: ProseNode[] = [];
  parts.forEach((part, i) => {
    if (i > 0) nodes.push(hardBreak ? hardBreak.create() : schema.text(" ", marks));
    if (part !== "") nodes.push(schema.text(part, marks));
  });
  return Fragment.fromArray(nodes);
}

/** Options for {@link buildReplacement}. */
export interface ReplaceOptions {
  /** Replace inside code blocks (default false). */
  readonly replaceInCode?: boolean;
  /** Positions inside these ranges are never edited (locked regions). */
  readonly locked?: readonly { readonly from: number; readonly to: number }[];
}

/**
 * Build ONE transaction that applies all replacements (single undo step, no O(n²) per-match steps).
 * Matches must come from a scan of `state.doc`; stale matches throw `E_CONFLICT` instead of corrupting text.
 */
export function buildReplacement(
  state: EditorState,
  matches: readonly Match[],
  replacement: Replacement,
  options: ReplaceOptions = {},
  existing?: Transaction,
): { tr: Transaction | null; report: ReplaceReport } {
  const t0 = performance.now();
  const skipped: { match: Match; reason: SkipReason }[] = [];
  const perBlock = new Map<number, { match: Match; text: string }[]>();
  let replaced = 0;
  for (const match of matches) {
    if (options.locked?.some((r) => match.from < r.to && match.to > r.from)) {
      skipped.push({ match, reason: "locked" });
      continue;
    }
    if (match.text.includes(ATOM)) {
      skipped.push({ match, reason: "atom" });
      continue;
    }
    let text =
      replacement.mode === "template" ? expandTemplate(replacement.text, match) : replacement.text;
    if (replacement.preserveCase) text = applyCase(text, match.text);
    const list = perBlock.get(match.blockPos) ?? [];
    list.push({ match, text });
    perBlock.set(match.blockPos, list);
  }
  const edits = new Map<number, NodeEdit>();
  for (const [pos, items] of perBlock) {
    edits.set(pos, (node) => {
      if (node.type.spec.code && !options.replaceInCode) {
        for (const { match } of items) skipped.push({ match, reason: "code" });
        return node;
      }
      const bt = blockText(node);
      let out = Fragment.empty;
      let cursor = 0;
      for (const { match, text } of items) {
        const last = match.offset + match.length - 1;
        if (bt.text.slice(match.offset, match.offset + match.length) !== match.text) {
          throw new MuharrirError(
            "E_CONFLICT",
            "The document changed since the search; run the search again.",
            { id: match.id },
          );
        }
        const rel = bt.at(match.offset);
        const relEnd = bt.at(last) + 1;
        out = out.append(node.content.cut(cursor, rel));
        const marks: readonly ProseMark[] =
          replacement.inheritMarks === "none" ? [] : (node.nodeAt(rel)?.marks ?? []);
        out = out.append(fragmentFor(state.schema, text, marks));
        cursor = relEnd;
        replaced++;
      }
      return node.copy(out.append(node.content.cut(cursor)));
    });
  }
  if (edits.size === 0)
    return { tr: null, report: { replaced: 0, skipped, durationMs: performance.now() - t0 } };
  const tr = existing ?? state.tr;
  rewriteNodes(tr, edits);
  if (replaced === 0)
    return { tr: null, report: { replaced: 0, skipped, durationMs: performance.now() - t0 } };
  return { tr, report: { replaced, skipped, durationMs: performance.now() - t0 } };
}
