import type { MuharrirEditor } from "../editor/types.ts";
import { createIdGenerator } from "../ids/generate.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { hashJSON } from "../stores/hash.ts";
import { createDraftSync, type DraftSync } from "./draft.ts";
import { measure, mentionsOf } from "./measure.ts";
import { createAttachmentTray } from "./tray.ts";
import type {
  ChatComposerOptions,
  ChatComposerState,
  ChatMessage,
  SubmitBlock,
  SubmitOutcome,
} from "./types.ts";
import { createTypingReporter } from "./typing.ts";

/** The keyboard event fields the composer reads (so it works with DOM, React and test events alike). */
export interface KeyEventLike {
  readonly key: string;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  /** IME composition in progress. */
  readonly isComposing?: boolean;
  /** `229` is what some browsers report for the key that ends a composition. */
  readonly keyCode?: number;
}

/** Headless chat composer: send semantics, drafts, attachments, limits, typing, quoting (`docs/internals/profiles.md §3`). */
export interface ChatComposer {
  /** Stable snapshot (same object until something changes): feed it to `useSyncExternalStore`. */
  state(): ChatComposerState;
  subscribe(listener: () => void): () => void;
  /**
   * Feed a `keydown` to the composer BEFORE the editor sees it. Returns `true` when it was handled (send / cancel) and
   * the caller must `preventDefault()` + stop propagation; `false` leaves the key to the editor (newline, IME…).
   */
  handleKeyDown(event: KeyEventLike): boolean;
  submit(): Promise<SubmitOutcome>;
  addFiles(files: readonly File[]): ReturnType<ReturnType<typeof createAttachmentTray>["addFiles"]>;
  removeAttachment(id: string): void;
  retryAttachment(id: string): boolean;
  /** Insert a quoted block with attribution at the top of the draft (reply). */
  quote(ref: { readonly author: string; readonly text: string }): void;
  /** Switch conversation: the current draft is saved under the old key, the new one restored. */
  setDraftKey(key: string): Promise<void>;
  /** The composer lost focus / was hidden: report "not typing", write the draft now. */
  blur(): void;
  destroy(): void;
}

const EMPTY: JSONObject = { type: "doc", content: [{ type: "paragraph" }] };
const STRUCTURED = ["codeBlock", "bulletList", "orderedList", "taskList"] as const;

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error);

/** Create a composer around an editor (profile `chat`, `comment` or any other). */
export function createChatComposer(
  editor: MuharrirEditor,
  options: ChatComposerOptions,
): ChatComposer {
  const submitOn = options.submitOn ?? "enter";
  const edit = options.mode === "edit";
  const limits = options.limits ?? {};
  const listeners = new Set<() => void>();
  const newKey = createIdGenerator();
  const tray = createAttachmentTray({
    uploader: options.uploader,
    transport: options.transport,
    max: limits.attachments ?? 10,
  });
  let status: "idle" | "sending" | "error" = "idle";
  let error: string | null = null;
  let snapshot: ChatComposerState | null = null;
  let locked = false;
  let destroyed = false;
  let lastAttempt: { readonly hash: string; readonly key: string } | null = null;
  let draftFailed = false;

  const invalidate = (): void => {
    snapshot = null;
    for (const l of [...listeners]) l();
  };
  const typing = options.onTypingChange
    ? createTypingReporter(options.onTypingChange, options.typingThrottleMs)
    : null;
  const draft: DraftSync | null =
    options.draft && !edit
      ? createDraftSync(
          options.draft.store,
          options.draft.key,
          {
            read: () => (editor.isEmpty() ? null : editor.getJSON()),
            onFailure(failed) {
              draftFailed = failed;
              invalidate();
            },
          },
          options.draft.debounceMs,
        )
      : null;

  const compute = (): ChatComposerState => {
    const m = measure(editor, limits, tray.items().length);
    const items = tray.items();
    const hasDone = items.some((i) => i.status === "done");
    const uploading = items.some((i) => i.status === "uploading");
    const failed = items.some((i) => i.status === "failed");
    const empty = m.empty && !hasDone;
    const over = m.over;
    const blocked =
      options.disabled === true ||
      status === "sending" ||
      empty ||
      Object.values(over).some(Boolean) ||
      failed ||
      (uploading && options.awaitUploads === "block");
    return {
      status,
      error,
      canSend: !blocked,
      empty,
      get characters() {
        return m.counts().characters;
      },
      get words() {
        return m.counts().words;
      },
      get mentions() {
        return m.counts().mentions;
      },
      over,
      nearLimit: m.nearLimit,
      attachments: items,
      draftError: draftFailed,
    };
  };

  // `change` is debounced (idle 400 ms); typing indicators and drafts need the edit itself. `selectionChange` is
  // emitted synchronously after every document change, and `version` tells an edit from a caret move.
  let seenVersion = editor.version;
  const onEdit = (): void => {
    if (editor.version === seenVersion) return;
    seenVersion = editor.version;
    typing?.keystroke();
    draft?.touch();
    if (status === "error") {
      status = "idle"; // editing after a failure starts a new attempt
      error = null;
    }
    invalidate();
  };
  /** Replace the content without counting it as the user typing. */
  const replace = (content: JSONObject, options?: { keepHistory?: boolean }): void => {
    editor.setContent(content, options);
    seenVersion = editor.version;
  };

  // Side effects (editor/tray subscriptions, draft restore) live between attach() and detach(). React strict mode
  // builds a discarded twin that is never subscribed to, so it never attaches and cannot double-report.
  let detachers: readonly (() => void)[] = [];
  const attach = (): void => {
    if (detachers.length > 0 || destroyed) return;
    seenVersion = editor.version;
    detachers = [
      editor.subscribe(invalidate),
      tray.subscribe(invalidate),
      editor.on("selectionChange", onEdit),
      editor.on("blur", () => composer.blur()),
    ];
    if (draft) {
      // Restore without clobbering anything the user already typed while the store was answering.
      void draft.restore().then((stored) => {
        if (stored && detachers.length > 0 && editor.isEmpty()) replace(stored);
      });
    }
  };
  const detach = (): void => {
    for (const off of detachers) off();
    detachers = [];
    typing?.stop();
    void draft?.flush();
  };

  const snapshotMessage = (): ChatMessage => {
    const json = editor.getJSON();
    const attachments = tray.done();
    const hash = hashJSON({ json, a: attachments.map((a) => a.id) });
    // A retry of unchanged content reuses its key so the host can recognize the duplicate (EC-CHT-03).
    const key = lastAttempt?.hash === hash ? lastAttempt.key : newKey();
    lastAttempt = { hash, key };
    return {
      json,
      markdown: editor.getMarkdown().output,
      text: editor.getText(),
      attachments,
      mentions: mentionsOf(json),
      idempotencyKey: key,
    };
  };

  const block = (reason: SubmitBlock): SubmitOutcome => ({ sent: false, reason });

  const composer: ChatComposer = {
    state: () => {
      snapshot ??= compute();
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      if (options.attach === "onSubscribe") attach();
      return () => {
        listeners.delete(listener);
        if (options.attach === "onSubscribe" && listeners.size === 0) detach();
      };
    },
    handleKeyDown(event) {
      if (event.isComposing || event.keyCode === 229) return false; // never send on a composition key (EC-CHT-02)
      if (event.key === "Escape" && edit && options.onCancel) {
        options.onCancel();
        return true;
      }
      if (event.key !== "Enter" || event.altKey) return false;
      const mod = event.ctrlKey === true || event.metaKey === true;
      const wantsSend = mod || edit || (submitOn === "enter" && event.shiftKey !== true);
      if (!wantsSend) return false;
      // Plain Enter inside code / lists keeps its editing meaning; ⌘/Ctrl+Enter always sends.
      if (!mod && STRUCTURED.some((name) => editor.isActive(name))) return false;
      if (submitOn === "mod-enter" && !mod && !edit) return false;
      void composer.submit();
      return true;
    },
    async submit() {
      if (destroyed) return block("disabled");
      if (locked) return block("pending"); // double-send guard (EC-CHT-04): synchronous, before any await
      const first = composer.state();
      if (options.disabled) return block("disabled");
      if (first.empty && tray.pending() === 0) return block("empty");
      if (Object.values(first.over).some(Boolean)) return block("over-limit");
      if (tray.pending() > 0 && options.awaitUploads === "block") return block("uploading");
      locked = true;
      status = "sending";
      error = null;
      invalidate();
      const mode = editor.mode;
      if (mode === "edit") editor.setMode("readOnly"); // nothing typed while the message is in flight is lost
      try {
        await tray.settled();
        if (tray.failed() > 0) throw new MuharrirError("E_IO", editor.t.t("chat.uploadFailed"));
        const message = snapshotMessage();
        if (message.text.trim() === "" && message.attachments.length === 0) {
          status = "idle";
          return block("empty");
        }
        await options.onSubmit(message);
        if (mode === "edit") editor.setMode("edit");
        replace(EMPTY);
        tray.clear();
        lastAttempt = null;
        typing?.stop();
        await draft?.clear();
        status = "idle";
        return { sent: true, message } as const;
      } catch (e) {
        status = "error";
        error = messageOf(e);
        return { sent: false, reason: "failed", error } as const;
      } finally {
        if (mode === "edit" && editor.mode === "readOnly") editor.setMode("edit");
        locked = false;
        invalidate();
      }
    },
    addFiles: (files) => tray.addFiles(files),
    removeAttachment: (id) => tray.remove(id),
    retryAttachment: (id) => tray.retry(id),
    quote(ref) {
      const lines = ref.text.split("\n").filter((l) => l !== "");
      const para = (text: string): JSONObject => ({
        type: "paragraph",
        content: [{ type: "text", text }],
      });
      const quoteNode: JSONObject = {
        type: "blockquote",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: ref.author, marks: [{ type: "bold" }] }],
          },
          ...lines.map(para),
        ],
      };
      const current = editor.getJSON({ compact: false });
      const body = Array.isArray(current["content"]) ? (current["content"] as JSONObject[]) : [];
      const rest = editor.isEmpty() ? [{ type: "paragraph" }] : body;
      replace({ type: "doc", content: [quoteNode, ...rest] }, { keepHistory: true });
      editor.focus("end");
    },
    async setDraftKey(key) {
      if (!draft) return;
      await draft.setKey(key);
      replace(EMPTY);
      const stored = await draft.restore();
      if (stored && editor.isEmpty()) replace(stored);
    },
    blur() {
      typing?.stop();
      void draft?.flush();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      detach();
      typing?.dispose();
      draft?.dispose();
      tray.dispose();
      listeners.clear();
    },
  };

  if (options.attach !== "onSubscribe") attach();
  return composer;
}
