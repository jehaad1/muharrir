import {
  builtinFeatureList,
  builtinImporters,
  builtinServices,
  type EditorOptions,
  LOCALES,
  type MuharrirEditor,
} from "@muharrir/core";
import type { DependencyList } from "react";
import { ChatComposer as ChatComposerBase, type ChatComposerProps } from "./chat/chat-composer.tsx";
import {
  type UseChatComposer,
  type UseChatComposerOptions,
  useChatComposer as useChatComposerBase,
} from "./chat/use-chat-composer.ts";
import { Editor as EditorBase, type EditorProps } from "./components/editor.tsx";
import { CatalogueContext } from "./context/catalogue.ts";
import { ImportersContext } from "./context/importers.ts";
import { LocalesContext } from "./context/locales.ts";
import { ServicesContext } from "./context/services.ts";
import { useCreateEditor as useCreateEditorBase } from "./hooks/use-create-editor.ts";
import {
  type UseScratchEditorOptions,
  useScratchEditor as useScratchEditorBase,
} from "./hooks/use-scratch-editor.ts";
import { LazyEditor as LazyEditorBase, type LazyEditorProps } from "./lazy/lazy-editor.tsx";
import {
  NestedEditorView as NestedEditorViewBase,
  type NestedEditorViewProps,
} from "./nested/nested-editor-view.tsx";

export { Content } from "./components/content-full.tsx";
export { useNestedEditor } from "./nested/use-nested-editor.ts";

// The components and hooks of the full entry: the lean ones plus "every built-in feature" as the default catalogue.

/** Provide every built-in feature to a component and everything below it. */
function withAllFeatures<P extends object>(
  Base: (props: P) => React.JSX.Element,
): (props: P) => React.JSX.Element {
  return function WithAllFeatures(props: P): React.JSX.Element {
    return (
      <CatalogueContext.Provider value={builtinFeatureList}>
        <ImportersContext.Provider value={builtinImporters}>
          <LocalesContext.Provider value={LOCALES}>
            <ServicesContext.Provider value={builtinServices}>
              <Base {...props} />
            </ServicesContext.Provider>
          </LocalesContext.Provider>
        </ImportersContext.Provider>
      </CatalogueContext.Provider>
    );
  };
}

/**
 * The batteries-included editor: provider, fixed toolbar, selection toolbar, content, status bar, with every built-in
 * feature available to the presets. Compose the parts yourself (`EditorProvider`, `Toolbar`, `EditorContent`…) for
 * anything else; import from `@muharrir/react/lean` / `@muharrir/react/profiles` for a smaller footprint.
 * @example
 * ```tsx
 * import { Editor } from "@muharrir/react";
 *
 * export const Page = () => (
 *   <Editor preset="blocks" content={doc} onChange={(change) => save(change.getJSON())} />
 * );
 * ```
 */
export const Editor: (props: EditorProps) => React.JSX.Element = withAllFeatures(EditorBase);
/**
 * Static first, editor on intent (every built-in feature available).
 * @example
 * ```tsx
 * import { LazyEditor } from "@muharrir/react";
 *
 * export const Row = () => <LazyEditor label="Description" preset="comment" content={doc} />;
 * ```
 */
export const LazyEditor: (props: LazyEditorProps) => React.JSX.Element =
  withAllFeatures(LazyEditorBase);
/**
 * The chat message composer (every built-in feature available to its profile).
 * @example
 * ```tsx
 * import { ChatComposer } from "@muharrir/react/profiles";
 *
 * export const Chat = () => (
 *   <ChatComposer onSubmit={async (message) => send(message.markdown)} />
 * );
 * ```
 */
export const ChatComposer: (props: ChatComposerProps) => React.JSX.Element =
  withAllFeatures(ChatComposerBase);
/** View of a nested editor (every built-in feature available). */
export const NestedEditorView: (props: NestedEditorViewProps) => React.JSX.Element =
  withAllFeatures(NestedEditorViewBase);

/** `locale: "ar"` → the built-in definition (the hooks below run outside the providers `withAllFeatures` adds). */
function withLocale<T extends { readonly locale?: EditorOptions["locale"] }>(options: T): T {
  const known = typeof options.locale === "string" ? LOCALES[options.locale] : undefined;
  return known ? { ...options, locale: known } : options;
}

/**
 * Create a stable editor instance with every built-in feature available (see `useCreateEditor` in the lean entry).
 * @example
 * ```tsx
 * import { useCreateEditor } from "@muharrir/react";
 *
 * export const useNote = (id: string) => useCreateEditor({ preset: "blocks", content: doc }, [id]);
 * ```
 */
export function useCreateEditor(
  options: EditorOptions = {},
  deps: DependencyList = [],
): MuharrirEditor {
  return useCreateEditorBase(
    withLocale({
      catalogue: builtinFeatureList,
      importers: builtinImporters,
      services: builtinServices,
      ...options,
    }),
    deps,
  );
}
/** A one-time editor with every built-in feature available. */
export function useScratchEditor(options: UseScratchEditorOptions = {}): MuharrirEditor {
  return useScratchEditorBase({
    catalogue: builtinFeatureList,
    importers: builtinImporters,
    services: builtinServices,
    ...options,
  });
}
/** Headless chat composer with every built-in feature available to its profile. */
export function useChatComposer(options: UseChatComposerOptions): UseChatComposer {
  return useChatComposerBase({
    ...options,
    editor: {
      catalogue: builtinFeatureList,
      importers: builtinImporters,
      services: builtinServices,
      ...options.editor,
    },
  });
}
