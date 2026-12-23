import type { MuharrirEditor, Store } from "@muharrir/core";
import { createStore } from "@muharrir/core";
import { buildContext } from "./context.ts";
import { type BeforeAI, gateAI } from "./gate.ts";
import { type AIProvider, collect, untilAborted } from "./protocol.ts";

/** Options of {@link createGhostController}. */
export interface GhostOptions {
  readonly provider: AIProvider;
  /** Quiet time before asking (default 800 ms). */
  readonly idleMs?: number;
  /** Don't ask before the block has this many characters (default 12). */
  readonly minChars?: number;
  /** Cost control: calls per sliding minute (default 20) and per controller lifetime (default 500). */
  readonly maxCallsPerMinute?: number;
  readonly maxCallsPerSession?: number;
  readonly maxTokens?: number;
  /** Veto per request (confidential pages). */
  readonly beforeAI?: BeforeAI;
  readonly enabled?: boolean;
  readonly clock?: () => number;
  readonly timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
  readonly newId?: () => string;
}

/** The ghost-text driver. */
export interface GhostController {
  /** The user-facing "AI suggestions" switch (host persists it). */
  readonly enabled: Store<boolean>;
  setEnabled(on: boolean): void;
  /** Requests made so far (tests, cost UI). */
  calls(): number;
  destroy(): void;
}

const TASK =
  "Continue the text at the end of the last block. Reply with ONLY the continuation (no quotes, no explanation), " +
  "at most one short sentence or about 20 words, in the same language, script and direction. " +
  "Start with a space if the text before it does not end with whitespace.";

/** How long to stop asking after a failure that the next pause in typing would only repeat. */
const REST_MS: Readonly<Record<string, number>> = {
  E_AI_RATE_LIMITED: 60_000,
  E_AI_UNAUTHORIZED: 300_000,
  E_AI_QUOTA: 300_000,
  E_AI_FAILED: 10_000,
};

/** Keep only a single-line plain continuation; models sometimes add fences, quotes or new paragraphs. */
export function cleanCompletion(raw: string): string {
  let text = raw.replace(/^```[a-z]*\n?|```$/gim, "").replace(/\r/g, "");
  const nl = text.indexOf("\n");
  if (nl >= 0) text = text.slice(0, nl);
  text = text.replace(/\s+$/, "");
  return text.length > 240 ? text.slice(0, 240) : text;
}

/**
 * Drive `editor.ghost` from a provider: after the user pauses at the end of a block, ask for a continuation and show
 * it as a suggestion. Any change aborts the request in flight; identical prefixes are answered from an LRU cache;
 * a per-minute and per-session cap bound the cost; `beforeAI` and the host policy can veto each request.
 */
export function createGhostController(
  editor: MuharrirEditor,
  options: GhostOptions,
): GhostController {
  const clock = options.clock ?? Date.now;
  const timers = options.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: opaque handle round-trip
  };
  const idleMs = options.idleMs ?? 800;
  const minChars = options.minChars ?? 12;
  const perMinute = options.maxCallsPerMinute ?? 20;
  const perSession = options.maxCallsPerSession ?? 500;
  const newId = options.newId ?? ((): string => Math.random().toString(36).slice(2, 10));
  const enabled = createStore(options.enabled ?? true);
  const cache = new Map<string, string>(); // LRU: insertion order = recency
  const recent: number[] = [];
  let timer: unknown = null;
  let abort: AbortController | null = null;
  let total = 0;
  let version = -1;
  let revisionSeen = -1;
  let destroyed = false;
  /** Nobody asked for a suggestion, so nobody is told it failed: asking just rests for a while. */
  let restUntil = Number.NEGATIVE_INFINITY;

  const cancel = (): void => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    abort?.abort();
    abort = null;
  };

  async function suggest(): Promise<void> {
    timer = null;
    const startedAt = editor.revision; // the world this request is about; any later change makes the answer stale
    if (!enabled.getSnapshot() || !editor.ghost.canShow() || !editor.isFocused) return;
    // The last thing done was an undo: what was just taken back (often an accepted suggestion) is not offered again.
    if (editor.can().redo()) return;
    const range = editor.selection.range();
    const block = editor.agent
      .serializeBlocks()
      .find((b) => range.from >= b.from && range.from <= b.to);
    if (!block || block.markdown.length < minChars) return;
    const key = `${block.id}:${block.markdown.slice(-200)}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      cache.delete(key);
      cache.set(key, cached);
      if (cached) editor.ghost.show(cached);
      return;
    }
    const now = clock();
    if (now < restUntil) return;
    while (recent.length > 0 && now - (recent[0] ?? 0) > 60_000) recent.shift();
    if (recent.length >= perMinute || total >= perSession) return;
    if (await gateAI(editor, { feature: "ghost" }, options.beforeAI)) return;
    // While the host was deciding, the user went on or switched suggestions off.
    if (destroyed || !enabled.getSnapshot() || editor.revision !== startedAt) return;
    recent.push(now);
    total++;
    const mine = new AbortController();
    abort = mine;
    const ctx = buildContext(editor, { feature: "ghost" });
    const stream = options.provider.stream(
      {
        requestId: `ghost-${newId()}`,
        feature: "ghost",
        messages: [
          { role: "system", content: `${ctx.system}\n\n${TASK}` },
          { role: "user", content: ctx.document },
        ],
        temperature: 0.3,
        maxTokens: options.maxTokens ?? 48,
      },
      { signal: mine.signal },
    );
    const result = await collect(untilAborted(stream, mine.signal));
    if (result.error) {
      const wait = result.error.details?.["retryAfterMs"];
      const rest = REST_MS[result.error.code] ?? 0;
      restUntil = clock() + Math.max(rest, typeof wait === "number" ? wait : 0);
    }
    if (mine.signal.aborted || result.error || editor.revision !== startedAt) return; // the user moved on
    // Cut off by the token limit: the last word may be half a word.
    const whole = result.finish === "length" ? result.text.replace(/\S+$/, "") : result.text;
    const text = cleanCompletion(whole);
    cache.set(key, text);
    if (cache.size > 100) cache.delete(cache.keys().next().value as string); // as-ok: size > 100 ⇒ there is a first key
    if (text) editor.ghost.show(text);
  }

  const stop = editor.subscribe(() => {
    if (editor.revision === revisionSeen) return;
    revisionSeen = editor.revision;
    // Our own `show()` bumps the revision too: only a document/selection change starts a new cycle.
    const v = editor.version;
    const hasGhost = editor.ghost.current() !== null;
    if (hasGhost && v === version) return;
    version = v;
    cancel();
    if (!hasGhost && enabled.getSnapshot())
      timer = timers.setTimeout(() => void suggest().catch(() => undefined), idleMs);
  });

  return {
    enabled,
    setEnabled(on) {
      enabled.set(on);
      if (!on) {
        cancel();
        editor.ghost.clear();
      }
    },
    calls: () => total,
    destroy() {
      destroyed = true;
      cancel();
      stop();
    },
  };
}
