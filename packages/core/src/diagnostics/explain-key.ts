import type { EditorMode } from "../events/types.ts";
import { eventKey, type KeyDescriptor } from "../registry/keymap/normalize.ts";
import type { KeymapRegistry } from "../registry/keymap/registry.ts";

/** What the key chain needs to know about the editor right now. */
export interface KeyContext {
  readonly composing: boolean;
  /** Open overlay (slash, mention, find…) or `null`. */
  readonly overlay: string | null;
  readonly mode: EditorMode;
  /** Node types from the selection head outward (innermost first), e.g. `["paragraph","listItem","bulletList","doc"]`. */
  readonly contextStack: readonly string[];
  readonly selection: "caret" | "range" | "node" | "gap";
}

/** One stage's verdict. */
export interface StageTrace {
  readonly stage: number;
  readonly name: string;
  readonly result: "skipped" | "passed" | "handled";
  readonly by?: string;
  readonly reason?: string;
}

/** Result of `explainKey`: which stage handled the key and why. */
export interface KeyTrace {
  readonly key: string;
  readonly stages: readonly StageTrace[];
  readonly winner: StageTrace;
}

// module-state-ok: immutable lookup table, never mutated
const OVERLAY_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Enter",
  "Tab",
  "Escape",
]);
// module-state-ok: immutable lookup table, never mutated
const EDIT_KEYS = new Set(["Enter", "Backspace", "Delete", "Tab"]);
// module-state-ok: immutable lookup table, never mutated
const NAVIGATION = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function isPrintable(key: string, event: KeyDescriptor): boolean {
  return key.length === 1 && !event.ctrlKey && !event.metaKey;
}

/** Trace a key through the deterministic resolution chain (`docs/internals/behaviors.md §1`) without dispatching it. */
export function explainKey(
  registry: KeymapRegistry,
  event: KeyDescriptor,
  ctx: KeyContext,
): KeyTrace {
  const key = eventKey(event, registry.isMac);
  const stages: StageTrace[] = [];
  const handled = (stage: number, name: string, by: string, reason: string): KeyTrace => {
    const winner: StageTrace = { stage, name, result: "handled", by, reason };
    stages.push(winner);
    return { key, stages, winner };
  };
  const pass = (stage: number, name: string, reason?: string): void => {
    stages.push({ stage, name, result: "passed", ...(reason ? { reason } : {}) });
  };

  if (ctx.composing || event.isComposing)
    return handled(
      0,
      "Composition guard",
      "ime",
      "IME composition in progress: only composition-safe keys proceed",
    );
  pass(0, "Composition guard");

  if (ctx.overlay && OVERLAY_KEYS.has(event.key))
    return handled(1, "Overlay owner", ctx.overlay, `Open ${ctx.overlay} consumes ${event.key}`);
  pass(
    1,
    "Overlay owner",
    ctx.overlay ? `${ctx.overlay} open but does not consume ${event.key}` : "no overlay open",
  );

  const editing = EDIT_KEYS.has(event.key) || isPrintable(event.key, event);
  if (ctx.mode !== "edit" && editing) {
    const allowed = ctx.mode === "checkOnly" && event.key === " ";
    if (!allowed)
      return handled(2, "Mode guard", ctx.mode, `Mode "${ctx.mode}" blocks editing keys`);
  }
  pass(2, "Mode guard");

  const candidates = registry.lookup(key);
  const inContext = (contexts: readonly string[] | undefined): boolean =>
    !contexts || contexts.length === 0 || contexts.some((c) => ctx.contextStack.includes(c));
  const rank = (b: { contexts?: readonly string[] | undefined }): number =>
    Math.min(
      ...(b.contexts ?? []).map((c) => ctx.contextStack.indexOf(c)).filter((i) => i >= 0),
      Number.POSITIVE_INFINITY,
    );

  const modal = candidates
    .filter((b) => b.stage === 3 && inContext(b.contexts))
    .sort((a, b) => rank(a) - rank(b))[0];
  if (modal) return handled(3, "Modal contexts", modal.id, `${modal.source}: ${modal.description}`);
  pass(3, "Modal contexts");

  const feature = candidates
    .filter((b) => b.stage === 4 && inContext(b.contexts))
    .sort((a, b) => rank(a) - rank(b))[0];
  if (feature)
    return handled(4, "Feature keymaps", feature.id, `${feature.source}: ${feature.description}`);
  pass(4, "Feature keymaps");

  if (
    (ctx.selection === "node" || ctx.selection === "gap") &&
    (NAVIGATION.has(event.key) || event.key === "Enter")
  ) {
    return handled(
      5,
      "Atom/gap handler",
      ctx.selection,
      `${ctx.selection} selection handles ${event.key}`,
    );
  }
  pass(5, "Atom/gap handler");

  const global = candidates.find((b) => b.stage === 6);
  if (global)
    return handled(6, "Global shortcuts", global.id, `${global.source}: ${global.description}`);
  pass(6, "Global shortcuts");

  return handled(
    7,
    "Browser/ProseMirror default",
    "default",
    "No Muharrir handler: native behavior applies",
  );
}
