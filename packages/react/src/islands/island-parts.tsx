import type {
  EditorMode,
  IslandHost,
  JSONObject,
  MuharrirEditor,
  NestedDocumentStore,
} from "@muharrir/core";
import { type MutableRefObject, useEffect, useMemo, useRef } from "react";
import { StaticBody } from "../components/static-body.tsx";
import { useEditorContext } from "../context/editor-context.tsx";
import { caretToX } from "../geometry/caret-near-x.ts";
import { isNearViewport } from "../geometry/viewport.ts";
import type { ChildEditor, NestedFrameProps, NestedFrames } from "./islands.tsx";
import type { LiveBudget } from "./live-budget.ts";
import { createProxyCommitter, type ProxyCommitter } from "./proxy-history.ts";
import { ReferencePicker } from "./reference-picker.tsx";

const sameJSON = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** `history: "proxy"`: child snapshots become undoable parent steps, after a pause / on blur / on Esc / on unmount. */
export function useProxyHistory(host: IslandHost, isRef: boolean): ProxyCommitter | null {
  const proxy = useMemo(
    () =>
      host.config.history === "proxy" && !isRef
        ? createProxyCommitter((next, undoable) => {
            // `Esc`/blur flush the child again with the same content: no second, identical undo step.
            if (!sameJSON(host.attrs().doc, next)) host.setDoc(next, { undoable });
          })
        : null,
    [host, host.config.history, isRef],
  );
  useEffect(() => () => proxy?.flush(), [proxy]);
  return proxy;
}

/** `lazy: "visible"`: a static render until the island nears the viewport or is used; then the real editor. */
export function useVisibleMount(
  host: IslandHost,
  mounted: boolean,
  setMounted: (value: boolean) => void,
): void {
  useEffect(() => {
    if (mounted || host.config.lazy !== "visible") return;
    const el = host.element;
    const view = el.ownerDocument.defaultView;
    if (!view || !("IntersectionObserver" in view)) {
      setMounted(true);
      return;
    }
    const observer = new view.IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setMounted(true);
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [host, mounted, setMounted]);
  useEffect(() => {
    if (mounted) host.element.dataset["mounted"] = "";
    else delete host.element.dataset["mounted"];
    // Until its document is loaded a reference block has only the preview to show; every other island shows its text.
    if (mounted || host.config.storage !== "reference") host.element.dataset["filled"] = "";
    else delete host.element.dataset["filled"];
  }, [host, mounted]);
}

/** The parent changed this island's document from outside (parent undo, remote edit, setContent): reload the child. */
export function useReloadOnExternalChange(
  stored: JSONObject | null,
  isRef: boolean,
  written: MutableRefObject<JSONObject | null>,
  reload: () => void,
): void {
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => {
    if (isRef) return;
    if (written.current !== stored && !sameJSON(written.current, stored)) {
      written.current = stored;
      latest.current();
    }
  }, [stored, isRef, written]);
}

/** `Enter` on the selected island focuses the child synchronously (mounting it first when it is still static). */
export function useEnterHandler(
  host: IslandHost,
  parent: MuharrirEditor,
  child: MutableRefObject<MuharrirEditor | null>,
  setMounted: (value: boolean) => void,
): void {
  const { announce } = useEditorContext();
  useEffect(() => {
    host.onEnter = (where) => {
      host.element.inert = false; // it was inert while the island was node-selected
      setMounted(true);
      const enter = (): void => {
        const c = child.current;
        if (!c) return void queueMicrotask(enter);
        c.focus(where);
        c.tiptap.view.focus(); // now, not a frame later: the next letter is typed in the card
        const x = host.element.dataset["enterX"];
        delete host.element.dataset["enterX"];
        if (x) caretToX(c, Number(x));
        announce(parent.t.t("island.enter"));
      };
      enter();
    };
    return () => {
      host.onEnter = null;
    };
  }, [host, parent, announce, child, setMounted]);
}

/** Registers a live island with the budget (EC-NST-15): the oldest idle one is flushed and made static. */
export function useLiveBudget(
  budget: LiveBudget | null,
  host: IslandHost,
  live: boolean,
  island: {
    child: { current: MuharrirEditor | null };
    flushRef: () => Promise<void>;
    saveFailed: boolean;
    unmount: () => void;
  },
): void {
  const latest = useRef(island);
  latest.current = island;
  useEffect(() => {
    if (!live || !budget) return;
    return budget.register(host.id, {
      busy: () => {
        const el = host.element;
        const active = el.ownerDocument.activeElement;
        if (latest.current.saveFailed || (active && el.contains(active))) return true;
        // Within a screenful of the viewport: evicting would only make the observer mount it again.
        return isNearViewport(el, 1);
      },
      evict: async () => {
        await latest.current.child.current?.flush();
        await latest.current.flushRef();
        latest.current.child.current = null;
        latest.current.unmount();
      },
    });
  }, [budget, host, live]);
}

/**
 * Search across islands: show hit `index` of the parent's query inside this island — mount the child, run the same
 * query in it and go to the hit (the child's own highlights/selection do the rest), then focus it.
 */
export function useRevealHandler(
  host: IslandHost,
  child: MutableRefObject<MuharrirEditor | null>,
  setMounted: (value: boolean) => void,
): void {
  useEffect(() => {
    host.reveal = (query, index) => {
      host.element.inert = false; // it was inert while the island was node-selected
      setMounted(true);
      let tries = 0;
      const show = (): void => {
        const c = child.current;
        if (!c) {
          if (tries++ < 120) globalThis.setTimeout(show, 16); // the child mounts asynchronously (lazy chunk, load)
          return;
        }
        c.search.setQuery(query);
        c.search.goTo(index);
        c.focus();
      };
      show();
    };
    return () => {
      host.reveal = null;
    };
  }, [host, child, setMounted]);
}

/** Which state the island body is in (the `status` a custom frame receives). */
export function islandStatus(s: {
  readonly mounted: boolean;
  readonly choosing: boolean;
  readonly circular: boolean;
  readonly isRef: boolean;
  readonly hasDoc: boolean;
  readonly loaded: "idle" | "loading" | "ready" | "missing" | "error";
}): NestedFrameProps["status"] {
  if (!s.mounted) return "static";
  if (s.choosing) return "choose";
  if (s.circular) return "circular";
  if (!s.isRef) return "ready";
  if (!s.hasDoc) return "missing";
  return s.loaded === "idle" ? "loading" : s.loaded;
}

/**
 * Keys at the edges of the child: `Esc` leaves the island (selecting it), arrows/Backspace at an edge hand the caret to
 * the parent. Never active while the picker is shown (it owns its keys).
 */
export function islandKeys(o: {
  readonly child: MutableRefObject<MuharrirEditor | null>;
  readonly host: IslandHost;
  readonly blocked: boolean;
  /** Also flush everything else that is pending (reference save, proxy commit). */
  readonly flush: () => void;
}): (e: React.KeyboardEvent) => void {
  return (e) => {
    const c = o.child.current;
    if (!c || o.blocked || e.nativeEvent.isComposing || e.defaultPrevented) return;
    if (e.key === "Escape") {
      // Overlays (slash menu, link popover) handle Esc first and stop it; what reaches here leaves the island.
      e.preventDefault();
      e.stopPropagation();
      c.flush();
      o.flush();
      o.host.select();
      return;
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const edge = c.selection.edge();
    const rtl = c.dir === "rtl";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const atStart = edge === "start" || edge === "both";
    const atEnd = edge === "end" || edge === "both";
    if (
      ((e.key === "ArrowUp" || e.key === back) && atStart) ||
      (e.key === "Backspace" && atStart && c.isEmpty())
    ) {
      e.preventDefault();
      e.stopPropagation();
      c.flush();
      if (e.key === "Backspace") o.host.select();
      else o.host.focusParent("before");
    } else if ((e.key === "ArrowDown" || e.key === forward) && atEnd) {
      e.preventDefault();
      e.stopPropagation();
      c.flush();
      o.host.focusParent("after");
    }
  };
}

/** Props of {@link IslandBody}. */
export interface IslandBodyProps {
  readonly status: NestedFrameProps["status"];
  readonly host: IslandHost;
  readonly parent: MuharrirEditor;
  readonly Child: ChildEditor;
  readonly store: NestedDocumentStore | undefined;
  readonly frames: NestedFrames | undefined;
  readonly depth: number;
  readonly doc: JSONObject;
  readonly readOnly: EditorMode | undefined;
  readonly childKey: string;
  readonly child: MutableRefObject<MuharrirEditor | null>;
  readonly onPick: (doc: { readonly id: string; readonly title: string | null }) => void;
  readonly onCancelPick: (() => void) | undefined;
  /** The picker was asked for (change) or the block was just inserted: take the focus. */
  readonly focusPicker: boolean;
  readonly onChange: (doc: JSONObject) => void;
}

/** The island body for a status: picker, static content, a message, or the child editor. */
export function IslandBody(p: IslandBodyProps): React.JSX.Element | null {
  const { host, parent, status } = p;
  const { theme } = useEditorContext();
  const { config } = host;
  const attrs = host.attrs();
  const isRef = config.storage === "reference";
  if (status === "choose" && p.store)
    return (
      <ReferencePicker
        store={p.store}
        t={parent.t}
        onCancel={p.onCancelPick}
        onPick={p.onPick}
        autoFocus={p.focusPicker}
      />
    );
  if (status === "static")
    return isRef ? null : (
      <StaticBody
        content={p.doc}
        preset={attrs.preset as never}
        {...(parent.dir ? { dir: parent.dir } : {})}
      />
    );
  if (status !== "ready") {
    const message: Record<string, string> = {
      loading: parent.t.t("nested.loading"),
      missing: parent.t.t("nested.missing"),
      error: parent.t.t("nested.missing"),
      circular: parent.t.t("nested.circular"),
    };
    return (
      <div className="muharrir-island__status" role="status" data-status={status}>
        {message[status]}
      </div>
    );
  }
  const limit = p.depth + 1 >= config.maxDepth;
  return (
    <p.Child
      key={p.childKey}
      preset={attrs.preset as never}
      content={p.doc}
      locale={parent.locale}
      theme={theme}
      frame="none"
      blocks={attrs.preset === "blocks"}
      {...(p.readOnly ? { mode: p.readOnly } : {})}
      {...(Object.keys(config.features).length > 0 || limit
        ? { features: { ...config.features, ...(limit ? { island: false } : {}) } }
        : {})}
      {...(!limit && config.feature ? { extend: [config.feature] } : {})}
      {...(p.store ? { nestedStore: p.store } : {})}
      {...(p.frames ? { nestedFrames: p.frames } : {})}
      onReady={(c) => {
        p.child.current = c;
        if (p.readOnly) c.setMode(p.readOnly);
      }}
      onChange={(change) => p.onChange(change.getJSON())}
    />
  );
}
