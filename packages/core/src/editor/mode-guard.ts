import type { EditorMode } from "../events/types.ts";
import { countGraphemes, graphemeStarts } from "../io/stats.ts";
import {
  type EditorView,
  Fragment,
  type KernelExtension,
  KernelExtensionBuilder,
  Plugin,
  PluginKey,
  type ProseNode,
  type Transaction,
} from "../kernel/index.ts";
import { hasLocked, lockedHit, stepsAddLock } from "./block-lock.ts";
import {
  blocksAdded,
  blocksIn,
  type LimitKind,
  limitRefusal,
  type Refusal,
} from "./limits-guard.ts";

/** Transaction meta key that bypasses the mode guard (host-initiated, e.g. remote sync). */
export const FORCE_META = "muharrir:force";
/** Transaction meta key carrying the {@link import("../events/types.ts").ChangeSource}. */
export const SOURCE_META = "muharrir:source";

/** How the guard tells the user about a refusal (spoken/announced; the host also gets a `notice`). */
export interface GuardHooks {
  readonly onLocked?: () => void;
  readonly onLimit?: (kind: LimitKind, max: number) => void;
}

/** The limit the guard refused most recently (a function so callers re-read it after a dispatch). */
export const lastRefusal = (state: GuardState): Refusal | null => state.refused;

/** Mutable state read by the guard on every transaction. */
export interface GuardState {
  mode: EditorMode;
  /** Character limit in grapheme clusters (`Infinity` = none). */
  maxCharacters: number;
  /** Block and nesting limits (`Infinity` = none). */
  maxBlocks: number;
  maxDepth: number;
  /** The limit the guard refused last (cleared by the caller before it dispatches), so APIs can report it (EC-LIM-03). */
  refused: Refusal | null;
}

/** The guard's state: a document from a newer schema (or whose migration failed) starts read-only; otherwise the requested mode (default `edit`). */
export function createGuardState(
  status: string,
  mode: EditorMode | undefined,
  limits: { readonly maxCharacters: number; readonly maxBlocks: number; readonly maxDepth: number },
): GuardState {
  return {
    mode: status === "newer" || status === "failed" ? "readOnly" : (mode ?? "edit"),
    maxCharacters: limits.maxCharacters,
    maxBlocks: limits.maxBlocks,
    maxDepth: limits.maxDepth,
    refused: null,
  };
}

/** How many grapheme clusters still fit when `selected` text is about to be replaced (`Infinity` without a limit). */
export function limitRoom(state: GuardState, docText: string, selected: string): number {
  if (!Number.isFinite(state.maxCharacters)) return Number.POSITIVE_INFINITY;
  return Math.max(0, state.maxCharacters - (countGraphemes(docText) - countGraphemes(selected)));
}

/** Keep the first `budget` grapheme clusters of a fragment (text cut at cluster boundaries, atoms count as one). */
export function truncateFragment(fragment: Fragment, budget: number): Fragment {
  let left = budget;
  const cut = (frag: Fragment): Fragment => {
    const kept: ProseNode[] = [];
    frag.forEach((node) => {
      if (left <= 0) return;
      if (node.isText) {
        const starts = graphemeStarts(node.text ?? "");
        const take = Math.min(left, starts.length);
        left -= take;
        kept.push(take === starts.length ? node : node.cut(0, starts[take] ?? 0));
      } else if (node.isLeaf) {
        kept.push(node);
        left -= 1;
      } else {
        const inner = cut(node.content);
        if (inner.size > 0 || node.content.size === 0) kept.push(node.copy(inner));
      }
    });
    return Fragment.fromArray(kept);
  };
  return cut(fragment);
}

/** Only `addMark`/`removeMark` of the `comment` mark: the one document change a commenter may make. */
function isCommentMarkOnly(tr: Transaction): boolean {
  return tr.steps.every((step) => {
    const json = step.toJSON() as { stepType?: string; mark?: { type?: string } };
    return (
      (json.stepType === "addMark" || json.stepType === "removeMark") &&
      json.mark?.type === "comment"
    );
  });
}

/** A short sideways shake of the locked block (Web Animations, so ProseMirror never sees an attribute change). */
function shake(view: EditorView | null, pos: number): void {
  const el = view?.nodeDOM(pos);
  const win = view?.dom.ownerDocument.defaultView;
  if (
    !(el instanceof HTMLElement) ||
    win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
  )
    return;
  el.animate?.(
    [
      { translate: "0" },
      { translate: "-4px" },
      { translate: "4px" },
      { translate: "-2px" },
      { translate: "0" },
    ],
    { duration: 260, easing: "ease-out" },
  );
}

/** `true`/`false` when the mode alone decides the transaction, `null` when the edit must still pass the other guards. */
function modeAllows(mode: EditorMode, tr: Transaction): boolean | null {
  if (mode === "readOnly" || mode === "locked") return false;
  if (mode === "commentOnly") return isCommentMarkOnly(tr); // docs/internals/collaboration.md §6.2
  if (mode !== "checkOnly") return null;
  // Only toggling `checked` on task items is allowed.
  return tr.steps.every((step, i) => {
    const json = step.toJSON() as { stepType?: string; attr?: string; pos?: number };
    if (json.stepType !== "attr" || json.attr !== "checked" || typeof json.pos !== "number")
      return false;
    return tr.docs[i]?.nodeAt(json.pos)?.type.name === "taskItem";
  });
}

/**
 * Mode + limits guard: the first line of the transaction pipeline (`docs/internals/architecture.md §4.2`). Rejects document changes
 * that the current mode forbids — including programmatic ones — so read-only is real, not cosmetic.
 */
export function modeGuardExtension(
  state: GuardState,
  { onLocked, onLimit }: GuardHooks = {},
): KernelExtension {
  /** `locked`: does the document contain any locked block? `blocks`: an upper bound of its block count. */
  interface Tracked {
    readonly locked: boolean;
    readonly blocks: number;
  }
  const key = new PluginKey<Tracked>("muharrirModeGuard");
  let view: EditorView | null = null;
  const refuse = (kind: LimitKind, max: number): false => {
    state.refused = { kind, max };
    onLimit?.(kind, max);
    return false;
  };
  return KernelExtensionBuilder.create({
    name: "muharrirModeGuard",
    priority: 1100,
    addProseMirrorPlugins() {
      return [
        new Plugin<Tracked>({
          key,
          state: {
            init: (_config, editorState) => ({
              locked: hasLocked(editorState.doc),
              blocks: Number.isFinite(state.maxBlocks) ? blocksIn(editorState.doc) : 0,
            }),
            apply(tr, tracked) {
              if (!tr.docChanged) return tracked;
              const locked = tracked.locked || stepsAddLock(tr);
              if (!Number.isFinite(state.maxBlocks)) return { locked, blocks: 0 };
              const bound = tracked.blocks + blocksAdded(tr);
              // Cheap while far from the limit; an exact recount (O(n)) only when the bound gets close.
              return { locked, blocks: bound > state.maxBlocks * 0.9 ? blocksIn(tr.doc) : bound };
            },
          },
          view(v) {
            view = v;
            return {
              destroy() {
                view = null;
              },
            };
          },
          filterTransaction(tr, editorState) {
            if (!tr.docChanged || tr.getMeta(FORCE_META) === true) return true;
            const byMode = modeAllows(state.mode, tr);
            if (byMode !== null) return byMode;
            const tracked = key.getState(editorState);
            if (tracked?.locked) {
              const hit = lockedHit(tr); // EC-MOD-04: a locked block refuses edits, drags and deletes
              if (hit >= 0) {
                onLocked?.();
                shake(view, hit);
                return false;
              }
            }
            // EC-LIM-03: one refusal vocabulary for every entry point (typing, commands, paste, blocks API, agent ops).
            const limit = limitRefusal(tr, editorState.doc, state, tracked?.blocks ?? 0);
            return limit ? refuse(limit.kind, limit.max) : true;
          },
        }),
      ];
    },
  });
}
