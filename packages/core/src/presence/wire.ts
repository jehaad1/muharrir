import type { Unsubscribe } from "../events/emitter.ts";
import { isRemote } from "../internal/transactions.ts";
import type { Kernel } from "../kernel/index.ts";
import type { PresenceAdapter } from "../sync/types.ts";
import { PRESENCE_META } from "./layer.ts";
import { stableSelection } from "./stable-range.ts";

/** Inputs of {@link attachPresence}. */
export interface PresenceWiring {
  readonly presence: PresenceAdapter;
  readonly kernel: Kernel;
  /** Notified after every applied transaction. */
  readonly subscribe: (listener: () => void) => Unsubscribe;
  readonly isFocused: () => boolean;
  /** Min gap between published selections (default 100 ms). */
  readonly throttleMs?: number;
  /** "Typing" turns off after this much quiet (default 1500 ms). */
  readonly typingMs?: number;
  readonly clock?: () => number;
  readonly timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

/**
 * Both directions of presence: redraw remote carets when the list changes, and publish the local selection / focused
 * block / typing flag (throttled, trailing edge so the final state always arrives). Returns the cleanup.
 */
export function attachPresence(w: PresenceWiring): () => void {
  const clock = w.clock ?? Date.now;
  const timers = w.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: opaque handle round-trip
  };
  const throttle = w.throttleMs ?? 100;
  let last = "";
  let lastSent = Number.NEGATIVE_INFINITY;
  let trailing: unknown = null;
  let typingTimer: unknown = null;
  let typing = false;

  const redraw = (): void => {
    if (w.kernel.isDestroyed) return;
    w.kernel.dispatch(
      w.kernel.state.tr.setMeta(PRESENCE_META, true).setMeta("addToHistory", false),
    );
  };
  const stopUsers = w.presence.users.subscribe(redraw);

  const publish = (): void => {
    trailing = null;
    if (w.kernel.isDestroyed) return;
    lastSent = clock();
    const selection = w.isFocused() ? stableSelection(w.kernel.state) : null;
    const key = JSON.stringify([selection, typing]);
    if (key === last) return;
    last = key;
    w.presence.setLocal({
      selection,
      typing,
      focusedBlock: selection?.end.blockId ?? null,
    });
  };
  const schedule = (): void => {
    const wait = lastSent + throttle - clock();
    if (wait <= 0) publish();
    else if (trailing === null) trailing = timers.setTimeout(publish, wait);
  };

  const stopEditor = w.subscribe(schedule);
  // What other people write changes this document too: only an edit made here is typing.
  const stopTyping = w.kernel.onTransaction(({ transaction }) => {
    if (!transaction.docChanged || isRemote(transaction)) return;
    typing = true;
    timers.clearTimeout(typingTimer);
    typingTimer = timers.setTimeout(() => {
      typing = false;
      publish();
    }, w.typingMs ?? 1500);
    schedule();
  });
  schedule();

  return () => {
    stopUsers();
    stopEditor();
    stopTyping();
    timers.clearTimeout(trailing);
    timers.clearTimeout(typingTimer);
    w.presence.setLocal({ selection: null, typing: false, focusedBlock: null });
  };
}
