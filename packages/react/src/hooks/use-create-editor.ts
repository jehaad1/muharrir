import {
  createEditor,
  type EditorOptions,
  type MuharrirEditor,
  MuharrirError,
} from "@muharrir/core/lean";
import { type DependencyList, useEffect, useMemo, useRef } from "react";
import { useCatalogue } from "../context/catalogue.ts";
import { useImporters } from "../context/importers.ts";
import { useLocales } from "../context/locales.ts";
import { useServices } from "../context/services.ts";

/**
 * Create a stable editor instance. It is headless until `<EditorContent>` mounts it, so this is safe during
 * SSR and React StrictMode (double render/effect): destruction is deferred and canceled when the same
 * instance is immediately re-attached. A new instance is created only when `deps` change; until then the options are
 * read once, except `mode`, which can change at any time.
 */
export function useCreateEditor(
  options: EditorOptions = {},
  deps: DependencyList = [],
): MuharrirEditor {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const provided = useCatalogue();
  const importers = useImporters();
  const locales = useLocales();
  const services = useServices();
  const catalogue = options.catalogue ?? provided;
  if (!catalogue)
    throw new MuharrirError(
      "E_FEATURE",
      "No feature catalogue: pass `catalogue` (see @muharrir/core/profiles) or use the components from `@muharrir/react`, which provide every built-in feature.",
    );
  const editor = useMemo(() => {
    // `onReady` is delivered after commit for the instance React actually keeps (StrictMode discards one render's instance).
    const { onReady: _deferred, ...rest } = optionsRef.current;
    // `locale: "ar"` is resolved through the table an ancestor provided (the full entry provides every built-in one).
    const named = typeof rest.locale === "string" ? locales?.[rest.locale] : undefined;
    return createEditor({
      ...rest,
      ...(named ? { locale: named } : {}),
      catalogue,
      ...(importers && !rest.importers ? { importers } : {}),
      ...(services && !rest.services ? { services } : {}),
      syncAttach: rest.syncAttach ?? "onMount",
    });
    // biome-ignore lint/correctness/useExhaustiveDependencies: identity is controlled by the caller's `deps`
  }, deps);
  const live = useRef<MuharrirEditor | null>(null);
  live.current = editor;
  const notified = useRef<MuharrirEditor | null>(null);
  useEffect(() => {
    if (notified.current === editor) return;
    notified.current = editor;
    optionsRef.current.onReady?.(editor);
  }, [editor]);
  // The one option that follows its prop: a page that turns read only keeps its editor, its caret and its undo history.
  const { mode } = options;
  useEffect(() => {
    if (mode) editor.setMode(mode);
  }, [editor, mode]);
  useEffect(() => {
    return () => {
      // Defer: StrictMode runs cleanup and immediately re-runs the effect with the same instance.
      queueMicrotask(() => {
        if (live.current !== editor) editor.destroy();
      });
    };
  }, [editor]);
  useEffect(() => {
    const e = editor;
    return () => {
      // Real unmount (no replacement instance): destroy on the next macrotask.
      setTimeout(() => {
        if (live.current === e && !e.isMounted) e.destroy();
      }, 0);
    };
  }, [editor]);
  return editor;
}
