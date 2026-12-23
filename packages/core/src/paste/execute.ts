import { type GuardState, limitRoom, SOURCE_META, truncateFragment } from "../editor/mode-guard.ts";
import type { Translator } from "../i18n/translator.ts";
import type { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { countGraphemes } from "../io/stats.ts";
import {
  closeHistory,
  Fragment,
  type Kernel,
  Slice,
  TextSelection,
  type Transaction,
} from "../kernel/index.ts";
import type { PolicyGuard } from "../policy/policy.ts";
import type { Env } from "../registry/types.ts";
import { type Built, buildSlice, needsHtmlCleaner } from "./build-slice.ts";
import { htmlCleaner, loadHtmlCleaner } from "./clean/load.ts";
import { planPaste } from "./plan.ts";
import { fromPasteSlice, sanitizeSlice, toPasteSlice } from "./slice-ops.ts";
import { describeTarget } from "./target.ts";
import {
  type ClipboardPayload,
  PASTE_DEFAULTS,
  type PasteHookContext,
  type PasteOptions,
  type PastePlan,
  type PasteSettings,
  type PasteTarget,
} from "./types.ts";

/** Typed result of a paste, for events and tests. */
export interface PasteOutcome {
  readonly handled: boolean;
  /** What took the paste; `"deferred"` when an HTML paste waits for the cleaner's chunk and lands when it arrives. */
  readonly handledBy: string;
  readonly notes: readonly string[];
}

/** Everything the executor needs from the editor (kept narrow so it is testable on its own). */
export interface PasteDeps {
  readonly kernel: () => Kernel | null;
  readonly env: Env;
  readonly editorId: string;
  readonly guard: GuardState;
  readonly policy: PolicyGuard;
  readonly settings: PasteSettings;
  readonly features: ReadonlySet<string>;
  readonly t: Translator;
  /** Parse Markdown into document JSON (the content engine). */
  readonly markdownToDoc: (markdown: string) => JSONObject;
  /** Normalize pasted block JSON (sanitizers, structure repair, limits). */
  readonly normalizeBlocks: (
    content: readonly Record<string, unknown>[],
  ) => readonly Record<string, unknown>[];
  readonly notice: (code: string, message: string, level?: "info" | "warning") => void;
  readonly onError: (error: MuharrirError | Error) => void;
  /** Copy dropped image URLs into storage (`rehostImages`); installed by the editor when it has an uploader. */
  readonly rehost?: (urls: readonly string[], fallback: (urls: readonly string[]) => void) => void;
}

/** Resolved options (settings over defaults). */
export function optionsOf(settings: PasteSettings): PasteOptions {
  const { hooks: _hooks, emptySelectionCopy: _copy, ...rest } = settings;
  return { ...PASTE_DEFAULTS, ...rest };
}

/** Run a host hook, isolating failures (EC-PST-20): a throwing hook never breaks the default pipeline. */
function guarded<T>(deps: PasteDeps, fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (error) {
    deps.onError(error instanceof Error ? error : new Error(String(error)));
    return fallback;
  }
}

const handled = (handledBy: string, notes: readonly string[] = []): PasteOutcome => ({
  handled: true,
  handledBy,
  notes,
});

const NOTICE_FOR: Readonly<
  Record<
    string,
    "paste.truncated" | "paste.flattened" | "paste.neutralised" | "paste.imagesDropped"
  >
> = {
  truncated: "paste.truncated",
  "depth-flattened": "paste.flattened",
  neutralised: "paste.neutralised",
  "images-dropped": "paste.imagesDropped",
}; // module-state-ok: immutable lookup table

/** The room the character limit leaves for what replaces the selection (`Infinity` without a limit). */
const roomFor = (deps: PasteDeps, state: Kernel["state"]): number => {
  const { from, to } = state.selection;
  return limitRoom(deps.guard, state.doc.textContent, state.doc.textBetween(from, to));
};

/** Cut a pasted slice to the character limit (EC-LIM-01); the host is told once, never silently. */
function fitSlice(deps: PasteDeps, state: Kernel["state"], slice: Slice): Slice {
  const room = roomFor(deps, state);
  if (countGraphemes(slice.content.textBetween(0, slice.content.size)) <= room) return slice;
  deps.notice("limit.pasteTruncated", deps.t.t("paste.truncated"), "warning");
  return new Slice(truncateFragment(slice.content, room), slice.openStart, slice.openEnd);
}

function fitText(deps: PasteDeps, state: Kernel["state"], text: string): string {
  const room = roomFor(deps, state);
  if (countGraphemes(text) <= room) return text;
  deps.notice("limit.pasteTruncated", deps.t.t("paste.truncated"), "warning");
  const frag = truncateFragment(Fragment.from(state.schema.text(text)), room);
  return frag.textBetween(0, frag.size);
}

function apply(deps: PasteDeps, kernel: Kernel, built: Built, origin: "paste" | "drop"): boolean {
  const { state } = kernel;
  let tr: Transaction = state.tr;
  if (built.kind === "slice") {
    const slice =
      deps.settings.hooks?.transformPastedSlice === undefined
        ? built.slice
        : (applySliceHook(deps, state.schema, built.slice, origin) ?? built.slice);
    tr = tr.replaceSelection(fitSlice(deps, state, slice));
  } else if (built.kind === "text") {
    tr = tr.insertText(fitText(deps, state, built.text));
  } else if (built.kind === "link") {
    const link = state.schema.marks["link"];
    if (!link) return false;
    tr = tr.addMark(state.selection.from, state.selection.to, link.create({ href: built.href }));
  } else return false;
  closeHistory(tr);
  tr.setMeta("paste", true)
    .setMeta("uiEvent", origin)
    .setMeta(SOURCE_META, origin)
    .scrollIntoView();
  return kernel.dispatch(tr);
}

function applySliceHook(
  deps: PasteDeps,
  schema: import("../kernel/index.ts").Schema,
  slice: import("../kernel/index.ts").Slice,
  origin: "paste" | "drop",
): import("../kernel/index.ts").Slice | null {
  const hooks = deps.settings.hooks;
  const k = deps.kernel();
  if (!hooks?.transformPastedSlice || !k) return null;
  const ctx: PasteHookContext = { origin, target: describeTarget(k.state, deps.features) };
  const out = guarded(
    deps,
    () => hooks.transformPastedSlice?.(toPasteSlice(slice), ctx),
    undefined,
  );
  return out ? fromPasteSlice(schema, out) : null;
}

/** Read what a paste would do without applying it (planning is pure; building reads `state` only). */
export function runPaste(
  deps: PasteDeps,
  payload: ClipboardPayload,
  origin: "paste" | "drop" = "paste",
  literal = false,
  rehost = true,
): PasteOutcome {
  const kernel = deps.kernel();
  const document = deps.env.document;
  if (!kernel || !document?.defaultView) return { handled: false, handledBy: "none", notes: [] };
  if (deps.guard.mode !== "edit" || !kernel.tiptap.isEditable) {
    deps.notice("paste.blocked", deps.t.t("paste.blocked"), "warning");
    return handled("blocked");
  }
  const options = optionsOf(deps.settings);
  const target = describeTarget(kernel.state, deps.features);
  const ctx: PasteHookContext = { origin, target };
  const hooks = deps.settings.hooks;
  const text =
    payload.text !== undefined && hooks?.transformPastedText
      ? guarded(
          deps,
          () => hooks.transformPastedText?.(payload.text ?? "", ctx) ?? payload.text,
          payload.text,
        )
      : payload.text;
  const html =
    payload.html !== undefined && hooks?.transformPastedHTML
      ? guarded(
          deps,
          () => hooks.transformPastedHTML?.(payload.html ?? "", ctx) ?? payload.html,
          payload.html,
        )
      : payload.html;
  const effective: ClipboardPayload = {
    ...payload,
    ...(text !== undefined ? { text } : {}),
    ...(html !== undefined ? { html } : {}),
  };
  const plan = planPaste(effective, target, options, literal, origin);
  const decision = deps.policy.check({
    action: origin === "drop" ? "drop" : "paste",
    detail: plan.kind,
  });
  if (decision !== true) {
    deps.notice("paste.denied", deps.t.t("paste.denied"), "warning");
    return handled("denied");
  }
  if (plan.kind === "files") return handled("files");
  if (plan.kind === "too-large") {
    const mb = `${(plan.bytes / 1024 / 1024).toFixed(1)} MB`;
    deps.notice("paste.tooLarge", deps.t.t("paste.tooLarge", { size: mb }), "warning");
    return handled("too-large");
  }
  if (plan.kind === "none") return { handled: false, handledBy: "none", notes: [] };
  if (plan.kind === "images" && rehost && options.rehostImages && deps.rehost) {
    // EC-MED-04: copy into storage; whatever cannot be fetched comes back as plain image-URL blocks at the drop point.
    const at = kernel.state.selection.from;
    deps.rehost(plan.urls, (failed) => {
      const k = deps.kernel();
      if (!k) return;
      k.dispatch(
        k.state.tr.setSelection(
          TextSelection.near(k.state.doc.resolve(Math.min(at, k.state.doc.content.size))),
        ),
      );
      runPaste(deps, { text: failed.join("\n") }, origin, false, false);
    });
    return handled("images-rehost");
  }
  if (needsHtmlCleaner(plan, effective.html) && !htmlCleaner()) {
    // The HTML cleaner is a chunk of its own (loaded when the editor is idle); a paste that beats it is applied when it
    // arrives, at the selection as it is then. Hooks and policy already ran: they are not asked twice.
    void loadHtmlCleaner().then(
      () => {
        const k = deps.kernel();
        const doc = deps.env.document;
        if (!k || !doc || deps.guard.mode !== "edit" || !k.tiptap.isEditable) return;
        const now = describeTarget(k.state, deps.features);
        const again = planPaste(effective, now, options, literal, origin);
        build(deps, k, doc, { plan: again, target: now, options, effective, origin });
      },
      (error: unknown) => deps.onError(error instanceof Error ? error : new Error(String(error))),
    );
    return handled("deferred");
  }
  return build(deps, kernel, document, { plan, target, options, effective, origin });
}

/** Build the slice for a plan and apply it (the half of a paste that may wait for the HTML cleaner). */
function build(
  deps: PasteDeps,
  kernel: Kernel,
  document: Document,
  job: {
    readonly plan: PastePlan;
    readonly target: PasteTarget;
    readonly options: PasteOptions;
    readonly effective: ClipboardPayload;
    readonly origin: "paste" | "drop";
  },
): PasteOutcome {
  const { plan, target, options, effective, origin } = job;
  const built = buildSlice({
    plan,
    state: kernel.state,
    target,
    options,
    document,
    editorId: deps.editorId,
    fallbackHtml: effective.html,
    fallbackText: effective.text,
    markdownToDoc: deps.markdownToDoc,
    sanitize: (slice, keep) =>
      sanitizeSlice(kernel.state.schema, slice, deps.normalizeBlocks, keep),
  });
  if (built.kind === "refused") {
    deps.notice("paste.tableTooLarge", deps.t.t("paste.tableTooLarge"), "warning");
    return handled(built.by);
  }
  if (built.kind === "nothing") return { handled: false, handledBy: built.by, notes: built.notes };
  if (!apply(deps, kernel, built, origin)) {
    deps.notice("paste.blocked", deps.t.t("paste.blocked"), "warning");
    return handled(built.by, built.notes);
  }
  for (const note of built.notes) {
    const key = NOTICE_FOR[note];
    if (key) deps.notice(key, deps.t.t(key), "info");
  }
  return handled(built.by, built.notes);
}
