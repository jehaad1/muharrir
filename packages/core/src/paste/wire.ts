import type { GuardState } from "../editor/mode-guard.ts";
import type { Emitter } from "../events/emitter.ts";
import type { EventMap } from "../events/types.ts";
import type { Translator } from "../i18n/translator.ts";
import type { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import type { ContentEngine } from "../io/content-engine.ts";
import {
  type EditorView,
  type Kernel,
  type KernelExtension,
  KernelExtensionBuilder,
  Plugin,
  PluginKey,
  TextSelection,
} from "../kernel/index.ts";
import type { PolicyGuard } from "../policy/policy.ts";
import type { Env } from "../registry/types.ts";
import { loadHtmlCleaner } from "./clean/load.ts";
import { copySlice, deleteCut, writeClipboard } from "./copy.ts";
import { urlsOnly } from "./detect.ts";
import type { Drop } from "./drop-point.ts";
import { type PasteDeps, type PasteOutcome, runPaste } from "./execute.ts";
import { kindsOf, readDataTransfer } from "./read.ts";
import type { ClipboardPayload, PasteSettings } from "./types.ts";

/** Inputs of {@link createPasteSystem}. */
export interface PasteWiring {
  readonly kernel: () => Kernel | null;
  readonly env: Env;
  readonly editorId: string;
  readonly guard: GuardState;
  readonly policy: PolicyGuard;
  readonly settings: PasteSettings;
  readonly features: ReadonlySet<string>;
  readonly t: Translator;
  readonly engine: ContentEngine;
  readonly emitter: Emitter<EventMap>;
  readonly onError: (error: MuharrirError | Error) => void;
  /** A lone URL was pasted as a link: (url, from, to). */
  readonly onUrl?: (url: string, from: number, to: number) => void;
  /** Files that arrived by paste or drop (`drop` = by a drop, and where); the upload pipeline takes them. */
  readonly onFiles?: (files: readonly File[], drop?: Drop) => void;
}

/** An `<img>` whose source is a base64 image; matched with `replace`, which resets `lastIndex`. */
// module-state-ok: immutable pattern, only used through String.replace
const DATA_IMG =
  /<img\b[^>]*?\bsrc\s*=\s*(["'])(data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+)\1[^>]*>/gi;

/** An `<img>` tag that names its real source elsewhere (lazy loading, `srcset`). */
// module-state-ok: immutable pattern, only used through RegExp.test without the g flag
const LAZY_SOURCE = /\s(?:data-src|data-lazy-src|data-original|data-srcset|srcset)\s*=/i;

/** Formats {@link ClipboardApi.serialize} can produce. */
export type CopyFormat = "markdown" | "html" | "json" | "text";

/** The editor's clipboard surface (`editor.clipboard`). */
export interface ClipboardApi {
  /** The selection (or the whole document when empty) in `format`; `null` when the editor is not ready. */
  serialize(format: CopyFormat): string | null;
  /** "Copy as Markdown/HTML/JSON/text" (EC-CPY-03): Clipboard API with an `execCommand` fallback. */
  copyAs(format: CopyFormat): Promise<boolean>;
  /** Run the paste pipeline programmatically (agents, tests, "paste as" menus). */
  paste(
    payload: ClipboardPayload,
    options?: { literal?: boolean; origin?: "paste" | "drop" },
  ): PasteOutcome;
}

/** The paste pipeline + copy/cut handlers as one engine extension, plus the public clipboard API. */
export function createPasteSystem(w: PasteWiring): {
  extension: KernelExtension;
  api: ClipboardApi;
} {
  const deps: PasteDeps = {
    kernel: w.kernel,
    env: w.env,
    editorId: w.editorId,
    guard: w.guard,
    policy: w.policy,
    settings: w.settings,
    features: w.features,
    t: w.t,
    markdownToDoc: (md) => w.engine.load(md, "markdown").json,
    normalizeBlocks: (content) => {
      const out = w.engine.normalize({ type: "doc", content: [...content] }).json["content"];
      return Array.isArray(out) ? (out as Record<string, unknown>[]) : [];
    },
    notice: (code, message, level = "info") => w.emitter.emit("notice", { code, message, level }),
    onError: w.onError,
    ...(w.onFiles
      ? {
          rehost: (urls: readonly string[], fallback: (failed: readonly string[]) => void) => {
            void import("./rehost.ts").then(async ({ fetchImages }) => {
              const done = await fetchImages(urls);
              if (done.files.length > 0) w.onFiles?.(done.files);
              if (done.failed.length > 0) fallback(done.failed);
            });
          },
        }
      : {}),
  };
  /**
   * Base64 images in pasted HTML (Word, Docs) never enter the document as `data:` URLs: the HTML keeps their alt text and
   * the bytes go to the upload pipeline (decoded in a lazy chunk). Returns the payload to paste and a "start uploads" hook.
   */
  const withoutDataImages = (
    payload: ClipboardPayload,
  ): { payload: ClipboardPayload; start: () => void } => {
    const urls: string[] = [];
    const html = payload.html?.replace(DATA_IMG, (tag, _q: string, url: string) => {
      // A lazy-loading page's placeholder: the real picture is named beside it, and the cleaner picks that one.
      if (LAZY_SOURCE.test(tag)) return tag;
      urls.push(url);
      return /\balt\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2] ?? "";
    });
    if (html === undefined || urls.length === 0) return { payload, start: () => undefined };
    const win = w.env.document?.defaultView;
    return {
      payload: { ...payload, html },
      start: () => {
        void import("./data-images.ts").then(({ filesFromDataUrls }) => {
          const found = win ? filesFromDataUrls(urls, win) : { files: [], skipped: urls.length };
          if (found.skipped > 0)
            deps.notice("paste.imagesDropped", w.t.t("paste.imagesDropped"), "warning");
          if (found.files.length > 0) w.onFiles?.(found.files);
        });
      },
    };
  };
  const emitPaste = (
    origin: "paste" | "drop",
    payload: ClipboardPayload,
    files: readonly File[],
    outcome: PasteOutcome,
    pos?: number,
  ): void =>
    w.emitter.emit("paste", {
      origin,
      kinds: kindsOf(payload),
      handledBy: outcome.handledBy,
      files,
      ...(pos !== undefined ? { pos } : {}),
    });

  let literalNext = false;
  const key = new PluginKey("muharrirClipboard");

  const handleCopy = (view: EditorView, e: ClipboardEvent, cut: boolean): boolean => {
    const slice = copySlice(view.state, w.settings.emptySelectionCopy ?? "none");
    const dt = e.clipboardData;
    if (!slice || !dt) return false;
    const decision = w.policy.check({ action: cut ? "cut" : "copy" });
    e.preventDefault();
    if (decision !== true) {
      deps.notice("copy.denied", w.t.t("copy.denied"), "warning");
      return true;
    }
    writeClipboard(dt, slice, { source: w.editorId, cut });
    if (cut && w.guard.mode === "edit" && view.editable) deleteCut(view);
    return true;
  };

  const extension = KernelExtensionBuilder.create({
    name: "muharrirClipboard",
    priority: 900,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key,
          view: () => {
            // The HTML cleaner is its own chunk: fetch it once the page is idle, so a paste rarely has to wait for it.
            const win = w.env.document?.defaultView;
            if (!win) return {};
            const warm = (): void => {
              loadHtmlCleaner().catch(() => undefined); // retried by the first paste that needs it
            };
            const idle = win.requestIdleCallback?.(warm, { timeout: 4000 });
            const timer = idle === undefined ? win.setTimeout(warm, 1500) : undefined;
            return {
              destroy: () => {
                if (idle !== undefined) win.cancelIdleCallback?.(idle);
                if (timer !== undefined) win.clearTimeout(timer);
              },
            };
          },
          props: {
            handleKeyDown(_view, event) {
              if (
                (event.ctrlKey || event.metaKey) &&
                event.shiftKey &&
                event.key.toLowerCase() === "v"
              )
                literalNext = true;
              return false;
            },
            handleDrop(view, event, _slice, moved) {
              const dt = event.dataTransfer;
              if (moved || !dt) return false; // internal text drags keep ProseMirror's own move semantics
              const { payload, files } = readDataTransfer(dt);
              if (kindsOf(payload).length === 0) return false;
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
              if (at) {
                const $pos = view.state.doc.resolve(at.pos);
                view.dispatch(view.state.tr.setSelection(TextSelection.near($pos)));
              }
              const outcome = runPaste(deps, payload, "drop");
              if (!outcome.handled) return false;
              event.preventDefault();
              view.focus(); // a drop leaves the focus where it was: Ctrl+Z would go nowhere
              if (outcome.handledBy === "files")
                w.onFiles?.(files, at ? { view, at, y: event.clientY } : undefined);
              emitPaste("drop", payload, files, outcome, at?.pos);
              return true;
            },
            handleDOMEvents: {
              copy: (view, e) => handleCopy(view, e as ClipboardEvent, false),
              cut: (view, e) => handleCopy(view, e as ClipboardEvent, true),
              /**
               * The event itself, not `handlePaste`: ProseMirror parses the whole clipboard before it asks that one,
               * a result nobody used (6 of the 16 seconds of a 1.2 MB page of tables).
               */
              paste(view, event) {
                if (!view.editable) return false;
                if (view.composing) return false; // EC-PST-16: composition owns the input
                const dt = event.clipboardData;
                if (!dt) return false;
                const { payload, files } = readDataTransfer(dt);
                const literal = literalNext;
                // A native Mod-Shift-V first fires an empty paste event: keep the flag until real content arrives.
                if (kindsOf(payload).length > 0) literalNext = false;
                const before = view.state.selection;
                const split = withoutDataImages(payload);
                const outcome = runPaste(deps, split.payload, "paste", literal);
                if (!outcome.handled) return false;
                const lone =
                  outcome.handledBy === "link" && before.empty
                    ? urlsOnly(payload.text ?? "")
                    : null;
                const only = lone?.length === 1 ? lone[0] : undefined;
                if (only) w.onUrl?.(only, before.from, view.state.selection.from);
                event.preventDefault();
                if (outcome.handledBy === "files") w.onFiles?.(files);
                split.start();
                emitPaste("paste", payload, files, outcome);
                return true;
              },
              keyup: () => {
                literalNext = false;
                return false;
              },
            },
          },
        }),
      ];
    },
  });

  const serialize = (format: CopyFormat): string | null => {
    const kernel = w.kernel();
    if (!kernel) return null;
    const slice = copySlice(kernel.state, "none");
    const content = slice
      ? ((slice.toJSON() as { content?: JSONObject[] } | null)?.content ?? [])
      : null;
    const doc: JSONObject = content
      ? w.engine.normalize({ type: "doc", content }).json
      : (kernel.state.doc.toJSON() as JSONObject); // as-ok: PM JSON is JSON-safe
    switch (format) {
      case "markdown":
        return w.engine.toMarkdown(doc).output;
      case "html":
        return w.engine.toHTML(doc);
      case "json":
        return JSON.stringify(w.engine.compact(doc));
      default:
        return w.engine.toText(doc);
    }
  };

  const writeText = async (text: string): Promise<boolean> => {
    const win = w.env.document?.defaultView;
    try {
      if (win?.navigator.clipboard) {
        await win.navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fall through to the legacy path */
    }
    const doc = w.env.document;
    if (!doc?.body) return false;
    const area = doc.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.insetBlockStart = "0";
    area.style.opacity = "0";
    doc.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = doc.execCommand("copy");
    } finally {
      area.remove();
    }
    return ok;
  };

  const api: ClipboardApi = {
    serialize,
    async copyAs(format) {
      if (w.policy.check({ action: "copy", detail: format }) !== true) {
        deps.notice("copy.denied", w.t.t("copy.denied"), "warning");
        return false;
      }
      const text = serialize(format);
      const ok = text !== null && (await writeText(text));
      deps.notice(
        ok ? "copy.done" : "copy.failed",
        ok ? w.t.t("copy.done", { format }) : w.t.t("copy.failed"),
        ok ? "info" : "warning",
      );
      return ok;
    },
    paste(payload, options) {
      const split = withoutDataImages(payload);
      const origin = options?.origin ?? "paste";
      const outcome = runPaste(deps, split.payload, origin, options?.literal === true);
      if (outcome.handled) split.start();
      if (outcome.handled) emitPaste(origin, payload, [], outcome);
      return outcome;
    },
  };
  return { extension, api };
}
