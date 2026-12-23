// The lean entry: every export of `@muharrir/react`, but components and hooks that create editors take their features
// from you (`catalogue` prop/option or `<CatalogueContext.Provider>`; ready-made sets in `@muharrir/core/profiles`), so a
// bundle contains only the features you import. See `profiles.tsx` for ready-made small editors.

export { ChatComposer } from "./chat/chat-composer.tsx";
export { useChatComposer } from "./chat/use-chat-composer.ts";
export { Content } from "./components/content.tsx";
export { Editor } from "./components/editor.tsx";
export { useCreateEditor } from "./hooks/use-create-editor.ts";
export { useScratchEditor } from "./hooks/use-scratch-editor.ts";
export { LazyEditor } from "./lazy/lazy-editor.tsx";
export { NestedEditorView } from "./nested/nested-editor-view.tsx";
export { useNestedEditor } from "./nested/use-nested-editor.ts";
export * from "./shared.ts";
