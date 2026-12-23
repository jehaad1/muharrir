import {
  createStore,
  diffText,
  err,
  type MuharrirEditor,
  MuharrirError,
  ok,
  type Result,
  type Store,
  type TextOp,
} from "@muharrir/core";
import { type AIAction, defaultActions } from "./actions.ts";
import { buildContext } from "./context.ts";
import { type BeforeAI, gateAI } from "./gate.ts";
import { type AIProvider, type FinishReason, untilAborted } from "./protocol.ts";
import { createMarkdownPreview, type PreviewState } from "./stream-markdown.ts";
import { trackRange } from "./track-range.ts";

/** Everything a UI needs to render one AI request. */
export interface AISessionState {
  readonly status: "streaming" | "done" | "error" | "aborted" | "committed" | "discarded";
  /** The generated Markdown so far (what will be committed). */
  readonly text: string;
  /** Block preview of `text` (auto-closed while streaming). */
  readonly preview: PreviewState;
  /** Word diff selection → result (replace actions only; recomputed when streaming ends). */
  readonly diff: readonly TextOp[] | null;
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly retryAfterMs?: number;
  } | null;
  readonly action: {
    readonly id: string;
    readonly label: string;
    readonly output: AIAction["output"];
  };
  readonly usage: { readonly promptTokens: number; readonly completionTokens: number } | null;
}

/** One running or finished AI request (the preview-then-commit flow). */
export interface AISession {
  readonly state: Store<AISessionState>;
  abort(): void;
  /** Run the same request again (new stream, same target). */
  regenerate(): void;
  /** Write the result into the document as ONE undo step. `replace` swaps the selection; `insert` goes below the caret block. */
  commit(mode?: "replace" | "insert"): Result<true>;
  /** Drop the result without touching the document. */
  discard(): void;
  /** Resolves when the stream ended (done / error / aborted). */
  readonly settled: Promise<void>;
}

/** Options of {@link createAIController}. */
export interface AIControllerOptions {
  readonly provider: AIProvider;
  readonly actions?: readonly AIAction[];
  readonly beforeAI?: BeforeAI;
  readonly budgetTokens?: number;
  readonly newId?: () => string;
}

/** Input of {@link AIController.start}. */
export interface StartInput {
  readonly params?: Readonly<Record<string, string>>;
  readonly prompt?: string;
}

/** The AI menu's engine. */
export interface AIController {
  /** Actions that make sense for the current selection (a range ⇒ selection actions; a caret ⇒ page actions). */
  available(): readonly AIAction[];
  start(actionId: string, input?: StartInput): AISession;
}

/** Ends that are not the end of the answer. */
const CUT_SHORT: readonly FinishReason[] = ["length", "content_filter"];
const EMPTY: PreviewState = { text: "", blocks: [], stable: 0 };

/**
 * Create the controller behind the AI menu. A request never writes to the document while streaming: it fills a
 * session (text, block preview, diff) the user can accept, regenerate or discard. Accepting is one transaction
 * attributed to the agent. The selection is captured at start and followed while others write around it; if the text
 * under it changed meanwhile, `replace` is refused (`E_CONFLICT`) instead of overwriting someone else's edit. An
 * answer that was cut short ends as an error: its text can be inserted or copied, but not put in the selection's place.
 */
export function createAIController(
  editor: MuharrirEditor,
  options: AIControllerOptions,
): AIController {
  const actions = options.actions ?? defaultActions;
  const newId = options.newId ?? ((): string => Math.random().toString(36).slice(2, 10));
  return {
    available() {
      const sel = editor.isMounted ? editor.selection.range() : { empty: true, blank: true };
      return actions.filter((a) =>
        a.scope === "any" ? true : a.scope === "selection" ? !sel.empty && !sel.blank : sel.empty,
      );
    },
    start(actionId, input = {}) {
      const action = actions.find((a) => a.id === actionId);
      const state = createStore<AISessionState>({
        status: "streaming",
        text: "",
        preview: EMPTY,
        diff: null,
        error: null,
        action: {
          id: actionId,
          label: action?.label ?? actionId,
          output: action?.output ?? "panel",
        },
        usage: null,
      });
      const patch = (p: Partial<AISessionState>): void =>
        state.set({ ...state.getSnapshot(), ...p });
      let controller = new AbortController();
      let settled: Promise<void> = Promise.resolve();
      if (!action) {
        patch({
          status: "error",
          error: { code: "E_NOT_FOUND", message: `Unknown AI action "${actionId}".` },
        });
        return {
          state,
          abort() {},
          regenerate() {},
          commit: () => err(new MuharrirError("E_NOT_FOUND", "Unknown action.")),
          discard() {},
          settled,
        };
      }

      // Capture the target now: the user may move the caret while the model writes.
      const range = editor.selection.range();
      const target = trackRange(editor, range.from, range.to);
      let selectedText = range.empty ? "" : editor.selection.get().text;
      const blocks = editor.agent.serializeBlocks();
      const caretBlock =
        blocks.find((b) => range.to >= b.from && range.to <= b.to) ?? blocks[blocks.length - 1];
      const blockId = caretBlock?.id ?? null;
      let preview = createMarkdownPreview({ parse: (md) => editor.agent.parseMarkdown(md) });

      const run = async (signal: AbortSignal): Promise<void> => {
        // Only the run on screen may write: one that was stopped or replaced has nothing more to say.
        const show = (p: Partial<AISessionState>): void => {
          if (!signal.aborted) patch(p);
        };
        const refuse = (e: MuharrirError): void => {
          const wait = e.details?.["retryAfterMs"];
          show({
            status: "error",
            error: {
              code: e.code,
              message: e.message,
              ...(typeof wait === "number" ? { retryAfterMs: wait } : {}),
            },
          });
        };
        const veto = await gateAI(editor, { feature: "menu", action: action.id }, options.beforeAI);
        if (veto) refuse(veto);
        if (veto || signal.aborted) return; // stopped while the host was deciding: nothing leaves the editor
        const ctx = buildContext(editor, {
          feature: "menu",
          ...(options.budgetTokens ? { budgetTokens: options.budgetTokens } : {}),
        });
        const task = action.prompt({
          selection: editor.policy.redact(selectedText, "ai"),
          params: input.params ?? {},
          userPrompt: input.prompt ?? "",
        });
        const stream = options.provider.stream(
          {
            requestId: `menu-${newId()}`,
            feature: "menu",
            messages: [
              { role: "system", content: ctx.system },
              { role: "user", content: `${task}\n\n${ctx.document}` },
            ],
            ...(action.temperature !== undefined ? { temperature: action.temperature } : {}),
          },
          { signal },
        );
        let text = "";
        for await (const e of untilAborted(stream, signal)) {
          if (signal.aborted) return;
          if (e.type === "text") {
            text += e.delta;
            show({ text, preview: preview.push(e.delta) });
          } else if (e.type === "usage")
            show({
              usage: { promptTokens: e.promptTokens, completionTokens: e.completionTokens },
            });
          else if (e.type === "error") {
            refuse(e.error);
            return;
          } else if (e.type === "finish" && e.reason === "aborted") {
            show({ status: "aborted" });
            return;
          } else if (e.type === "finish" && CUT_SHORT.includes(e.reason)) {
            // Half an answer must not pass for a whole one: replacing the selection with it would lose text.
            refuse(new MuharrirError("E_AI_BAD_OUTPUT", `The answer was cut short (${e.reason}).`));
            return;
          }
        }
        const diff =
          action.output === "replace" && selectedText ? diffText(selectedText, text.trim()) : null;
        show({ status: "done", diff });
      };
      const launch = (): void => {
        controller = new AbortController();
        const { signal } = controller;
        let end: () => void = () => undefined;
        settled = new Promise<void>((r) => {
          end = r;
        });
        // Stopping counts at once, even when the host or the provider takes its time to notice.
        signal.addEventListener("abort", end, { once: true });
        run(signal)
          .catch((e: unknown) => {
            if (!signal.aborted)
              patch({
                status: "error",
                error: { code: "E_AI_FAILED", message: e instanceof Error ? e.message : String(e) },
              });
          })
          .finally(end);
      };
      const stop = (): void => {
        controller.abort();
        if (state.getSnapshot().status === "streaming") patch({ status: "aborted" });
      };
      launch();

      return {
        state,
        get settled() {
          return settled;
        },
        abort: stop,
        regenerate() {
          controller.abort();
          // What stands there now is what is worked on: after a conflict, trying again would only repeat it.
          const now = selectedText ? target.read() : null;
          if (now) selectedText = now;
          preview = createMarkdownPreview({ parse: (md) => editor.agent.parseMarkdown(md) });
          patch({
            status: "streaming",
            text: "",
            preview: EMPTY,
            diff: null,
            error: null,
            usage: null,
          });
          launch();
        },
        commit(mode) {
          const s = state.getSnapshot();
          const how = mode ?? (action.output === "replace" && selectedText ? "replace" : "insert");
          // What came before a failure is worth keeping, but only next to the text, never in its place.
          const ready =
            s.status === "done" ||
            s.status === "aborted" ||
            (s.status === "error" && how === "insert");
          if (!ready)
            return err(new MuharrirError("E_INVALID_ARGUMENT", "There is nothing to commit yet."));
          const text = s.text.trim();
          if (text === "")
            return err(new MuharrirError("E_INVALID_ARGUMENT", "The result is empty."));
          if (how === "replace") {
            const at = selectedText ? target.find(selectedText) : null;
            if (!at)
              return err(
                new MuharrirError(
                  "E_CONFLICT",
                  "The text changed while the AI was writing. Regenerate to continue.",
                ),
              );
            const report = editor.agent.replaceRange(at, text);
            if (!report.committed)
              return err(
                new MuharrirError(
                  "E_POLICY",
                  report.errors[0]?.message ?? "The change was refused.",
                ),
              );
          } else {
            const exists = blockId ? editor.agent.blockHash(blockId as never) : null; // as-ok: ids are validated block ids
            if (!blockId || exists === null)
              return err(
                new MuharrirError("E_CONFLICT", "The place for the text no longer exists."),
              );
            const report = editor.agent.applyOperations([
              { op: "insert_blocks", position: { after: blockId as never }, markdown: text },
            ]); // as-ok: validated id
            if (!report.committed)
              return err(
                new MuharrirError(
                  "E_POLICY",
                  report.errors[0]?.message ?? "The change was refused.",
                ),
              );
          }
          target.release();
          patch({ status: "committed" });
          return ok(true);
        },
        discard() {
          controller.abort();
          target.release();
          patch({ status: "discarded" });
        },
      };
    },
  };
}
