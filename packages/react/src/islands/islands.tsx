import type {
  AnyFeature,
  EditorMode,
  IslandHost,
  JSONObject,
  MuharrirEditor,
  NestedDocumentStore,
} from "@muharrir/core";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { type ThemeName, useEditorContext } from "../context/editor-context.tsx";
import { caretX } from "../geometry/caret-near-x.ts";
import { createPositionService } from "../geometry/position-service.ts";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { BlockErrorBoundary } from "../ui/block-error-boundary.tsx";
import { Icon } from "../ui/icons.tsx";
import {
  IslandBody,
  islandKeys,
  islandStatus,
  useEnterHandler,
  useLiveBudget,
  useProxyHistory,
  useReloadOnExternalChange,
  useRevealHandler,
  useVisibleMount,
} from "./island-parts.tsx";
import { createLiveBudget, type LiveBudget } from "./live-budget.ts";
import { titleOf, useReferenceDocument } from "./reference.ts";

/** How deep islands are nested (0 = the page). Children at the maximum depth get no island feature. */
const DepthContext = createContext(0);
/** The ids of the reference documents open above this island: a block that would open one of them again is a cycle. */
const RefChainContext = createContext<readonly string[]>([]);
/** The live-editor budget of this `<Islands>` layer (null = unlimited). */
const BudgetContext = createContext<LiveBudget | null>(null);
/** Default number of nested editors kept mounted at once. */
const DEFAULT_MAX_LIVE = 24;
const EMPTY: JSONObject = { type: "doc", content: [{ type: "paragraph" }] };

/** The props the island layer passes to the child editor (the real `<Editor>` is injected to avoid an import cycle). */
export interface ChildEditorProps {
  readonly preset: never;
  readonly content: JSONObject;
  readonly locale: string;
  readonly frame: "none";
  /** The parent's theme: an island is never light on a dark page. */
  readonly theme: ThemeName;
  readonly blocks: boolean;
  readonly mode?: EditorMode;
  readonly features?: Readonly<Record<string, boolean>>;
  /** Custom nested blocks the child may contain (the block itself, so reference chains work until the depth limit). */
  readonly extend?: readonly AnyFeature[];
  readonly nestedStore?: NestedDocumentStore;
  readonly nestedFrames?: NestedFrames;
  readonly onReady: (editor: MuharrirEditor) => void;
  readonly onChange: (change: { getJSON(): JSONObject }) => void;
}
/** What a custom frame around a nested block gets (`<Editor nestedFrames={{ noteCard: Frame }}>`). */
export interface NestedFrameProps {
  readonly host: IslandHost;
  /** Cached or loaded title of a reference block. */
  readonly title: string | null;
  /** `static` = the child editor is not mounted yet. */
  readonly status: "static" | "loading" | "ready" | "missing" | "circular" | "error" | "choose";
  /** The last save of a reference block failed. */
  readonly saveFailed: boolean;
  /** The island body (child editor, static content or a status message). */
  readonly children: React.ReactNode;
}
/** Chrome around the body of a nested block: title bar, color, delete button… */
export type NestedFrame = (props: NestedFrameProps) => React.JSX.Element;
/** Frames by block id. */
export type NestedFrames = Readonly<Record<string, NestedFrame>>;

/** The component that renders a child editor (`<Editor>`). */
export type ChildEditor = (props: ChildEditorProps) => React.JSX.Element;

/**
 * Renders the child editor of every island into its host element (`editor.islands`). Implements the island protocol
 * (docs/internals/nested-editors.md §4) once: isolated events, synchronous focus hand-off at the child's edges, `Esc` → select the island,
 * `Enter` on a selected island enters it, mode cascade, lazy mounting, persistence without parent undo steps.
 */
export function Islands({
  Child,
  store,
  frames,
  maxLive = DEFAULT_MAX_LIVE,
}: {
  Child: ChildEditor;
  store?: NestedDocumentStore | undefined;
  frames?: NestedFrames | undefined;
  /** At most this many lazy nested editors stay mounted; the least recently used idle ones return to static. */
  maxLive?: number | undefined;
}): React.JSX.Element | null {
  const { editor } = useEditorContext();
  const budget = useMemo(() => createLiveBudget(maxLive), [maxLive]);
  const hosts = useSyncExternalStore(
    (cb) => editor.islands.subscribe(cb),
    () => editor.islands.list(),
    () => editor.islands.list(),
  );
  useIslandEntry(editor);
  if (hosts.length === 0) return null;
  return (
    <BudgetContext.Provider value={budget}>
      {hosts.map((host) =>
        createPortal(
          <BlockErrorBoundary key={host.id} editor={editor} data={() => host.attrs()}>
            <IslandEditor host={host} parent={editor} Child={Child} store={store} frames={frames} />
          </BlockErrorBoundary>,
          host.element,
          host.id, // by its id, not its place: moving one card leaves the editors in the others alone
        ),
      )}
    </BudgetContext.Provider>
  );
}

/** Keys that go from the page into an island (docs/internals/nested-editors.md §4 "Focus entry"): `Enter` on a selected one, an arrow toward one. */
function useIslandEntry(editor: MuharrirEditor): void {
  useEffect(() => {
    if (!editor.isMounted) return;
    const dom = editor.tiptap.view.dom;
    const onKey = (e: KeyboardEvent): void => {
      if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.target !== dom) return; // a key of a nested editor is its own
      if (e.key.startsWith("Arrow")) {
        const next = islandToward(editor, e.key);
        if (!next?.host.onEnter) return;
        e.preventDefault();
        e.stopPropagation();
        // The same place across the line, as between any two lines.
        if (e.key === "ArrowUp" || e.key === "ArrowDown")
          next.host.element.dataset["enterX"] = String(caretX(editor));
        next.host.onEnter(next.where);
        return;
      }
      if (e.key !== "Enter") return;
      const host = editor.islands.list().find((h) => h.selected);
      if (!host?.editable || !host.onEnter) return;
      e.preventDefault();
      e.stopPropagation();
      host.onEnter("start");
    };
    dom.addEventListener("keydown", onKey, true);
    return () => dom.removeEventListener("keydown", onKey, true);
  }, [editor]);
}

/** The island an arrow key would step over from the caret, and the end of it that is nearer. */
function islandToward(
  editor: MuharrirEditor,
  key: string,
): { readonly host: IslandHost; readonly where: "start" | "end" } | null {
  const { view, state } = editor.tiptap;
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || !editor.isEditable) return null;
  const way = key.slice("Arrow".length).toLowerCase() as "up" | "down" | "left" | "right"; // as-ok: the four arrow keys
  const rtl = createPositionService(() => view).directionAt($from.pos) === "rtl";
  const back = way === "up" || way === (rtl ? "right" : "left");
  if (!view.endOfTextblock(way)) return null;
  for (let depth = $from.depth - 1; depth >= 0; depth--) {
    const parent = $from.node(depth);
    const at = $from.index(depth) + (back ? -1 : 1);
    if (at < 0 || at >= parent.childCount) continue; // the edge of a list or a column: what is beside that
    const id: unknown = parent.child(at).attrs["id"];
    const host = editor.islands.list().find((h) => h.id === id);
    return host ? { host, where: back ? "end" : "start" } : null;
  }
  return null;
}

function IslandEditor({
  host,
  parent,
  Child,
  store,
  frames,
}: {
  host: IslandHost;
  parent: MuharrirEditor;
  Child: ChildEditor;
  store: NestedDocumentStore | undefined;
  frames: NestedFrames | undefined;
}): React.JSX.Element {
  const depth = useContext(DepthContext);
  const chain = useContext(RefChainContext);
  const budget = useContext(BudgetContext);
  const { announce } = useEditorContext();
  const { config } = host;
  const attrs = host.attrs();
  const isRef = config.storage === "reference";
  const circular = isRef && attrs.docId !== null && chain.includes(attrs.docId);
  const parentMode = useEditorState(parent, (e) => e.mode, Object.is);
  const [mounted, setMounted] = useState(config.lazy === "eager");
  const [revision, setRevision] = useState(0);
  const [picking, setPicking] = useState(false);
  const child = useRef<MuharrirEditor | null>(null);
  const written = useRef<JSONObject | null>(attrs.doc);
  const proxy = useProxyHistory(host, isRef);

  useVisibleMount(host, mounted, setMounted);
  const ref = useReferenceDocument(
    store,
    isRef ? attrs.docId : null,
    isRef && mounted && !circular,
    config.onMissing,
  );
  useEffect(() => {
    if (ref.saveFailed) announce(parent.t.t("nested.saveFailed"));
  }, [ref.saveFailed, announce, parent]);
  useReloadOnExternalChange(attrs.doc, isRef, written, () => setRevision((r) => r + 1));
  useEnterHandler(host, parent, child, setMounted);
  useRevealHandler(host, child, setMounted);
  useLiveBudget(budget, host, mounted && config.lazy !== "eager", {
    child,
    flushRef: ref.flush,
    saveFailed: ref.saveFailed,
    unmount: () => setMounted(false),
  });

  const readOnly: EditorMode | undefined =
    parentMode === "edit" && host.editable ? undefined : "readOnly";
  // Mode cascades down at runtime (a read-only parent makes the island read-only); a child may be stricter, never looser.
  useEffect(() => {
    child.current?.setMode(readOnly ?? "edit");
  }, [readOnly]);

  // The frame goes away (moved, deleted, the page closed) with text that is not written yet.
  useLayoutEffect(
    () => () => {
      void child.current?.flush();
    },
    [],
  );

  // A reference block with no document yet (or a "change document" in progress) shows the picker when the store can list.
  const canPick = isRef && host.editable && typeof store?.list === "function";
  const choosing = isRef && canPick && (attrs.docId === null || picking);
  const status = islandStatus({
    mounted,
    choosing,
    circular,
    isRef,
    hasDoc: attrs.docId !== null,
    loaded: ref.state.status,
  });
  const onKeyDownCapture = islandKeys({
    child,
    host,
    blocked: choosing,
    flush: () => {
      void ref.flush();
      proxy?.flush();
    },
  });

  const doc = (isRef ? ref.state.doc : attrs.doc) ?? EMPTY;
  const body = (
    <IslandBody
      status={status}
      host={host}
      parent={parent}
      Child={Child}
      store={store}
      frames={frames}
      depth={depth}
      doc={doc}
      readOnly={readOnly}
      childKey={`${host.id}:${revision}:${ref.state.revision}`}
      child={child}
      onPick={(picked) => {
        setPicking(false);
        host.setReference({ docId: picked.id, title: picked.title });
      }}
      onCancelPick={attrs.docId === null ? undefined : () => setPicking(false)}
      focusPicker={picking || host.selected}
      onChange={(next) => {
        if (isRef) {
          const title = titleOf(next) ?? attrs.title;
          ref.save(next, title);
          if (title !== attrs.title) host.setReference({ title });
          return;
        }
        written.current = next;
        if (proxy) proxy.push(next);
        // A block that was moved has a new frame: what was typed just before goes with it (EC-NST-09).
        else if (host.element.isConnected) host.setDoc(next);
        else
          queueMicrotask(() => {
            const moved = parent.islands.get(host.id); // the new frame registers itself in the same task
            if (moved !== host) moved?.setDoc(next);
          });
      }}
    />
  );
  const Frame = frames?.[config.block];
  const title = isRef ? (ref.state.title ?? attrs.title) : null;

  return (
    <DepthContext.Provider value={depth + 1}>
      <RefChainContext.Provider value={isRef && attrs.docId ? [...chain, attrs.docId] : chain}>
        <div
          className="muharrir-island__frame"
          data-save-failed={ref.saveFailed ? "" : undefined}
          onKeyDownCapture={onKeyDownCapture}
          onPointerDownCapture={() => {
            budget?.touch(host.id);
            if (config.lazy === "focus") setMounted(true);
          }}
          onFocusCapture={() => budget?.touch(host.id)}
          onBlurCapture={isRef ? () => void ref.flush() : proxy ? proxy.flush : undefined}
        >
          {canPick && mounted && !choosing && attrs.docId !== null ? (
            <button
              type="button"
              className="muharrir-island__change"
              aria-label={parent.t.t("nested.pick.change")}
              title={parent.t.t("nested.pick.change")}
              onClick={() => setPicking(true)}
            >
              <Icon name="refresh" />
            </button>
          ) : null}
          {Frame ? (
            <Frame host={host} title={title} status={status} saveFailed={ref.saveFailed}>
              {body}
            </Frame>
          ) : (
            body
          )}
        </div>
      </RefChainContext.Provider>
    </DepthContext.Provider>
  );
}
