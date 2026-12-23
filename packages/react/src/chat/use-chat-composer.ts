import {
  type ChatComposer,
  type ChatComposerOptions,
  type ChatComposerState,
  createChatComposer,
  type EditorOptions,
  type JSONObject,
  type MuharrirEditor,
} from "@muharrir/core";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useCreateEditor } from "../hooks/use-create-editor.ts";

/** Options of {@link useChatComposer}: composer behavior plus the editor it wraps. */
export interface UseChatComposerOptions extends ChatComposerOptions {
  /** Profile of the underlying editor (default `chat`; `comment` adds task lists and highlight). */
  readonly preset?: "chat" | "comment" | "mini" | "inline";
  readonly locale?: string;
  readonly placeholder?: string;
  /** Start content (edit mode, or a restored message). */
  readonly initial?: JSONObject;
  /** Extra editor options (features, limits…). */
  readonly editor?: Omit<EditorOptions, "preset" | "content" | "locale" | "placeholder">;
}

/** What the hook returns. */
export interface UseChatComposer {
  readonly editor: MuharrirEditor;
  readonly composer: ChatComposer;
  readonly state: ChatComposerState;
}

/**
 * Headless chat composer for React: an editor plus the send/draft/attachment state machine, with the snapshot
 * subscribed through `useSyncExternalStore` (no host re-render per transaction beyond what the state changes).
 * Callbacks may change identity every render; the composer always calls the latest ones.
 */
export function useChatComposer(options: UseChatComposerOptions): UseChatComposer {
  const latest = useRef(options);
  latest.current = options;
  const editor = useCreateEditor(
    {
      preset: options.preset ?? "chat",
      ...(options.locale ? { locale: options.locale } : {}),
      ...(options.placeholder ? { placeholder: options.placeholder } : {}),
      ...(options.initial ? { content: options.initial } : {}),
      ...(options.editor ?? {}),
    },
    [],
  );
  const composer = useMemo(
    () =>
      createChatComposer(editor, {
        ...latest.current,
        attach: "onSubscribe",
        // Late-bound: hosts pass inline arrows that close over fresh state each render.
        onSubmit: (m) => latest.current.onSubmit(m),
        ...(latest.current.onCancel ? { onCancel: () => latest.current.onCancel?.() } : {}),
        ...(latest.current.onTypingChange
          ? { onTypingChange: (t: boolean) => latest.current.onTypingChange?.(t) }
          : {}),
      }),
    [editor],
  );
  const live = useRef(composer);
  live.current = composer;
  useEffect(
    () => () => {
      // StrictMode runs the cleanup and re-runs the effect with the same instance: destroy only a replaced one.
      queueMicrotask(() => {
        if (live.current !== composer) composer.destroy();
      });
      setTimeout(() => {
        if (live.current === composer && !editor.isMounted) composer.destroy();
      }, 0);
    },
    [composer, editor],
  );
  const state = useSyncExternalStore(composer.subscribe, composer.state, composer.state);
  return { editor, composer, state };
}
