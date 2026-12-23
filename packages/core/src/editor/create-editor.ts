import { createCircuitBreaker } from "../diagnostics/circuit-breaker.ts";
import { createFlightRecorder } from "../diagnostics/flight-recorder.ts";
import { createMetrics } from "../diagnostics/metrics.ts";
import { createChangeScheduler, drainChanges } from "../events/change-scheduler.ts";
import { createEmitter } from "../events/emitter.ts";
import type { BlockChange, ChangeSource, EditorMode, EventMap } from "../events/types.ts";
import { resolveLocale } from "../i18n/resolve.ts";
import { repairIdsTransaction } from "../ids/block-id-plugin.ts";
import { silentLogger, systemClock } from "../internal/env.ts";
import { MuharrirError, toMuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { err, ok, type Result } from "../internal/result.ts";
import { createContentEngine } from "../io/content-engine.ts";
import { textStats } from "../io/stats.ts";
import { closeHistory, type Kernel, type ProseNode } from "../kernel/index.ts";
import { createPasteSystem } from "../paste/wire.ts";
import { createExports } from "../policy/exports.ts";
import { createPolicyGuard } from "../policy/policy.ts";
import type { Issue } from "../schema/issues.ts";
import type { SearchSession } from "../search/session.ts";
import { announceFrom, guardHooks } from "./announce.ts";
import { createBlocksApi } from "./blocks-api.ts";
import { bootKernel } from "./boot-kernel.ts";
import { createDocSerializer } from "./change-event.ts";
import { sourceOf } from "./change-source.ts";
import { createCommandFacades } from "./commands.ts";
import { createDiagnosticsApi } from "./diagnostics-api.ts";
import { createFlagsApi } from "./flags-api.ts";
import { createFocus, forwardFocusEvents } from "./focus.ts";
import { createGhostApi } from "./ghost-api.ts";
import { commentsFor, inertAgent, inertJournal, inertSearch } from "./inert-services.ts";
import { createMediaSystems } from "./media-systems.ts";
import { createGuardState, FORCE_META, modeGuardExtension, SOURCE_META } from "./mode-guard.ts";
import { observe } from "./observability.ts";
import { createSelectionApi, createTriggerApi } from "./selection-api.ts";
import { activeStateWith, createSyncLink, withSync } from "./sync-wire.ts";
import type { EditorOptions, MuharrirEditor } from "./types.ts";
import { createViewAttributes } from "./view-attributes.ts";

const EMPTY_DOC: JSONObject = { type: "doc", content: [{ type: "paragraph" }] };

/**
 * Create an editor. Headless by default (no DOM required); pass `element` to mount a view.
 * Content is migrated, sanitized and repaired before it ever reaches the engine; problems are reported, never silent.
 */
export function createEditor(input: EditorOptions = {}): MuharrirEditor {
  const startedAt = performance.now();
  const options = withSync(input);
  const logger = options.logger ?? silentLogger;
  const engine = createContentEngine({
    ...options,
    ...(options.placeholder !== undefined
      ? { features: { ...options.features, placeholder: { text: options.placeholder } } }
      : {}),
  });
  const { compiled } = engine;
  const t = compiled.translator;
  const metrics = createMetrics();
  const breaker = createCircuitBreaker({
    onOpen: (name, error) => logger.error(`Circuit opened: ${name}`, error),
  });
  const recorder = createFlightRecorder(options.flightRecorder);
  const emitter = createEmitter<EventMap>(
    logger,
    (error, event) => {
      metrics.inc("errors");
      breaker.record(`event:${String(event)}`, error);
    },
    options.onEvent as never, // as-ok: the option is typed per event name; the emitter tap is the same shape
  );
  observe(emitter, metrics, startedAt);
  const policy = createPolicyGuard(options.policy, {
    onDenied: (ctx, reason) =>
      options.onError?.(new MuharrirError("E_POLICY", reason, { action: ctx.action })),
  });
  const id = options.id ?? `ed_${compiled.newId()}`;

  const loaded = engine.load(
    options.content ?? EMPTY_DOC,
    options.contentType ?? "json",
    options.allowNewer ? { allowNewer: options.allowNewer } : {},
  );
  if (loaded.status === "newer" && options.allowNewer === "refuse") {
    throw new MuharrirError(
      "E_UNSUPPORTED",
      'Document was written by a newer schema version and allowNewer is "refuse".',
    );
  }
  const guard = createGuardState(loaded.status, options.mode, compiled.limits);
  const editableFor = (m: EditorMode): boolean => m === "edit" || m === "checkOnly";
  const locale = resolveLocale(options.locale);
  const viewAttributes = createViewAttributes({ options, guard, t, locale });
  const dirOf = (docDir: unknown): "ltr" | "rtl" =>
    docDir === "ltr" || docDir === "rtl" ? docDir : viewAttributes.baseDir;
  let safeMode = false;
  let kernel: Kernel;
  // The highlight plugin reads the search session lazily (the session needs the kernel, the plugin is part of it).
  const holder: { search: SearchSession | null; kernel: Kernel | null } = {
    search: null,
    kernel: null,
  };
  const services = options.services ?? {};
  const highlights = services.search?.highlight(() => holder.search?.highlights() ?? null);
  const media = createMediaSystems({
    compiled,
    kernel: () => (holder.kernel?.isDestroyed === false ? holder.kernel : null),
    emitter,
    policy,
    t,
    canEdit: () => guard.mode === "edit",
    uploader: options.uploader,
    uploads: options.uploads,
    bookmarkResolver: options.bookmarkResolver,
    embedOptions: () => compiled.embedOptions,
  });
  const pasteSystem = createPasteSystem({
    onFiles: media.onFiles,
    onUrl: media.onUrl,
    kernel: () => (holder.kernel?.isDestroyed === false ? holder.kernel : null),
    env: compiled.env,
    editorId: id,
    guard,
    policy,
    settings: options.paste ?? {},
    features: new Set(compiled.features.keys()),
    t,
    engine,
    emitter,
    onError: (error) => options.onError?.(toMuharrirError(error, "E_FEATURE")),
  });
  const booted = bootKernel({
    options,
    compiled,
    guard,
    content: loaded.json,
    editable: editableFor(guard.mode),
    extras: [
      modeGuardExtension(guard, guardHooks(emitter, t)),
      ...(highlights ? [highlights] : []),
      pasteSystem.extension,
    ],
    attributes: viewAttributes,
    logger,
  });
  kernel = booted.kernel;
  safeMode = booted.safeMode;

  const repair = repairIdsTransaction(kernel.state, compiled.newId);
  if (repair) kernel.dispatch(repair.setMeta(FORCE_META, true));

  let version = 0;
  let revision = 0;
  const listeners = new Set<() => void>();
  let savedVersion = 0;
  let ready = false;
  let destroyed = false;
  let lastSource: ChangeSource = "local";
  let lastEmittedDoc: ProseNode = kernel.state.doc;
  const blockSubscribers = new Set<(changes: readonly BlockChange[]) => void>();

  const { fullJSON, jsonOf, makeEvent } = createDocSerializer(engine);

  const journal = (services.journal ?? inertJournal)({
    settings: options.sync ? undefined : options.journal, // the adapter owns persistence (no double journaling)
    document: compiled.env.document,
    emitter,
    t,
    clock: systemClock,
    getJSON: () => fullJSON(kernel.state.doc),
    version: () => version,
    apply: (json) => editor.setContent(json, { emit: true, keepHistory: true }).ok,
  });
  const scheduler = createChangeScheduler(
    () => {
      const doc = kernel.state.doc;
      const event = makeEvent(doc, lastSource, version, lastEmittedDoc, (v) => v !== savedVersion);
      lastEmittedDoc = doc;
      if (blockSubscribers.size > 0) {
        const changes = event.changes();
        if (changes.length > 0) for (const cb of [...blockSubscribers]) cb(changes);
      }
      emitter.emit("change", event);
      options.onChange?.(event);
      journal.touch();
    },
    { idleMs: options.change?.idleMs ?? 400, maxWaitMs: options.change?.maxWaitMs ?? 5000 },
  );

  const fire = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        logger.error("Subscriber threw", error);
      }
    }
  };
  kernel.onTransaction(({ transaction, appended }) => {
    if (destroyed) return;
    const t0 = performance.now();
    metrics.inc("transactions");
    revision++;
    // Bumped BEFORE the subscribers run: a subscriber that compares `editor.version` (the status bar's lint, counts)
    // must see the change of the very transaction it is notified about, not only of the next one.
    if (transaction.docChanged) version++;
    announceFrom(transaction, t, emitter);
    fire();
    if (transaction.docChanged) {
      metrics.inc("docChanges");
      const selection = { from: kernel.state.selection.from, to: kernel.state.selection.to };
      recorder.record(transaction, sourceOf(transaction), selection);
      for (const extra of appended) recorder.record(extra, "appended", selection);
      lastSource = sourceOf(transaction);
      scheduler.touch();
    }
    if (transaction.selectionSet || transaction.docChanged) {
      const { from, to } = kernel.state.selection;
      emitter.emit("selectionChange", { from, to });
    }
    metrics.set("lastTransactionMs", performance.now() - t0);
  });

  const NON_MUTATING = new Set(["selectAll", "focus", "blur", "requestComment"]);
  const notify = (): void => {
    revision++;
    fire();
  };
  forwardFocusEvents(kernel.tiptap, emitter, notify);

  const facades = createCommandFacades(
    kernel.tiptap,
    (name) => !destroyed && (editableFor(guard.mode) || NON_MUTATING.has(name)),
    kernel.stats,
  );
  const blocks = createBlocksApi({
    state: () => kernel.state,
    dispatch: (tr) => kernel.dispatch(tr),
    normalizeChildren: (children) => {
      const result = engine.normalize({ type: "doc", content: [...children] });
      const content = result.json["content"];
      return Array.isArray(content) ? (content as JSONObject[]) : [];
    },
    cleanAttrs: engine.sanitizeAttrs,
    newId: compiled.newId,
    ...(services.sort ? { sort: services.sort } : {}),
    subscribe: (cb) => {
      blockSubscribers.add(cb);
      return () => blockSubscribers.delete(cb);
    },
  });

  const diagnostics = createDiagnosticsApi({
    kernel,
    compiled,
    guard,
    breaker,
    recorder,
    metrics,
    rawContent: () => (safeMode ? options.content : undefined),
    report: (e) => options.onError?.(toMuharrirError(e, "E_FEATURE")),
  });
  const agent = (services.agent ?? inertAgent)({
    kernel,
    compiled,
    engine,
    guard,
    editable: () => editableFor(guard.mode),
    presetId:
      typeof options.preset === "string" ? options.preset : (options.preset?.id ?? "blocks"),
  });

  const search = services.search
    ? services.search.session({
        kernel: () => kernel,
        guard,
        metrics,
        islands: compiled.islands,
        destroyed: () => destroyed,
      })
    : inertSearch();
  holder.search = search;
  holder.kernel = kernel;
  const comments = commentsFor(compiled.services, {
    kernel: () => holder.kernel,
    features: new Set(compiled.features.keys()),
    store: options.comments,
    emitter,
    mode: () => guard.mode,
    t,
    sourceMeta: SOURCE_META,
  });

  const focusApi = createFocus(kernel, () => destroyed);
  const syncLink = createSyncLink(options.sync, {
    kernel,
    get editor() {
      return editor;
    },
    load: (json) => engine.load(json).json,
    notify: (message) => emitter.emit("notice", { code: "sync.locked", message, level: "warning" }),
  });
  const editor: MuharrirEditor = {
    id,
    get mode() {
      return guard.mode;
    },
    get dir() {
      return dirOf(kernel.state.doc.attrs["dir"]);
    },
    locale: locale.id,
    get isReady() {
      return ready;
    },
    get isDestroyed() {
      return destroyed;
    },
    get isEditable() {
      return editableFor(guard.mode);
    },
    env: compiled.env,
    t,
    get version() {
      return version;
    },
    get dirty() {
      return version !== savedVersion;
    },
    getJSON: (o) => jsonOf(kernel.state.doc, o),
    ...createExports({
      engine,
      guard: policy,
      policy: options.policy,
      json: () => fullJSON(kernel.state.doc),
    }),
    stats: (o) => textStats(kernel.state.doc, o),
    setContent(content, o): Result<readonly Issue[]> {
      try {
        const result = engine.load(
          content,
          o?.contentType ?? "json",
          options.allowNewer ? { allowNewer: options.allowNewer } : {},
        );
        const next = kernel.schema.nodeFromJSON(result.json); // the KERNEL schema: nodes must share its type identities
        if (o?.keepHistory === true) {
          kernel.dispatch(closeHistory(kernel.state.tr)); // the replacement is its own undo step, never merged with typing
          const tr = closeHistory(
            kernel.state.tr.replaceWith(0, kernel.state.doc.content.size, next.content),
          );
          for (const [key, value] of Object.entries(next.attrs)) {
            if (kernel.state.doc.attrs[key] !== value) tr.setDocAttribute(key, value);
          }
          kernel.dispatch(tr.setMeta(SOURCE_META, "import").setMeta(FORCE_META, true));
        } else {
          kernel.replaceDoc(next); // fresh state: history, ids and selection are reset (EC-UND-07, EC-SEL-19)
          notify();
          emitter.emit("selectionChange", {
            from: kernel.state.selection.from,
            to: kernel.state.selection.to,
          });
        }
        if (o?.emit !== true) {
          scheduler.cancel();
          savedVersion = version;
          lastEmittedDoc = kernel.state.doc;
        } else if (o.keepHistory !== true) {
          version++;
          lastSource = "import";
          scheduler.touch();
        }
        emitter.emit("issues", result.issues);
        return ok(result.issues);
      } catch (error) {
        const e = toMuharrirError(error, "E_SCHEMA");
        emitter.emit("error", e);
        options.onError?.(e);
        return err(e);
      }
    },
    isEmpty() {
      const doc = kernel.state.doc;
      return (
        doc.childCount === 1 &&
        doc.firstChild?.type.name === "paragraph" &&
        doc.firstChild.content.size === 0
      );
    },
    setMode(mode) {
      if (guard.mode === mode) return;
      guard.mode = mode;
      kernel.setEditable(editableFor(mode));
      if (!editableFor(mode)) editor.trigger.close(); // an open `/` or `@` menu has nothing left to do (EC-MOD-01)
      emitter.emit("modeChange", { mode });
      notify(); // UI bindings re-render (toolbar enabled state, placeholder)
    },
    mount: (element) => {
      metrics.time("mount", () => kernel.mount(element), "mountMs");
      if (options.syncAttach === "onMount") syncLink.ensure();
      focusApi.applyPending();
    },
    unmount: () => kernel.unmount(),
    get isMounted() {
      return kernel.isMounted;
    },
    isActive: (name, attrs) => kernel.tiptap.isActive(name, attrs as never),
    getAttributes: (name) => kernel.tiptap.getAttributes(name),
    activeState: () => activeStateWith(kernel, options.sync),
    focus: focusApi.focus,
    blur() {
      kernel.tiptap.commands.blur();
    },
    setScrollMargin: (margin) => kernel.setScrollMargin(margin),
    get isFocused() {
      return kernel.isMounted && kernel.tiptap.isFocused;
    },
    blocks,
    commands: facades.commands,
    chain: facades.chain,
    can: facades.can,
    selection: createSelectionApi(kernel, compiled.selectionContexts),
    search,
    clipboard: pasteSystem.api,
    uploads: media.uploads,
    sync: options.sync ?? null,
    comments: comments.api,
    flags: createFlagsApi(() => holder.kernel),
    ghost: createGhostApi({
      kernel: () => holder.kernel,
      enabled: compiled.features.has("ghost"),
      canEdit: () => guard.mode === "edit",
    }),
    embeds: media.embeds,
    islands: compiled.islands,
    databases: compiled.databases,
    recovery: journal.recovery,
    trigger: createTriggerApi(kernel, () => editableFor(guard.mode)),
    agent,
    keymap: compiled.keymap,
    policy,
    get safeMode() {
      return safeMode;
    },
    diagnostics,
    on: emitter.on,
    once: emitter.once,
    flush: () => scheduler.flush(),
    markSaved(v) {
      savedVersion = v ?? version;
      journal.saved();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get revision() {
      return revision;
    },
    features: new Set(compiled.features.keys()),
    catalogue: compiled.catalogue,
    tiptap: kernel.tiptap,
    destroy() {
      if (destroyed) return;
      // The last batch of typing is delivered, not dropped (a host closing right after a keystroke still saves it).
      drainChanges(scheduler, (error) => logger.error("Final change listener threw", error));
      journal.dispose();
      media.dispose();
      comments.dispose();
      syncLink.destroy();
      destroyed = true;
      emitter.emit("destroy", undefined);
      kernel.destroy();
      emitter.clear();
      listeners.clear();
      blockSubscribers.clear();
    },
  };

  ready = true;
  emitter.emit("ready", { issues: loaded.issues });
  if (loaded.issues.length > 0) {
    emitter.emit("issues", loaded.issues);
    options.onLoadIssues?.(loaded.issues);
  }
  options.onReady?.(editor);
  journal.start();
  if (options.syncAttach !== "onMount") syncLink.ensure();
  return editor;
}
