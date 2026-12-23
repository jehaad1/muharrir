"use dom";
import "@muharrir/styles/muharrir.css"; // one stylesheet: tokens, content, UI, mobile
import type { DomEditorHandle } from "@muharrir/expo";
import { DomEditor, type DomEditorWebProps } from "@muharrir/expo/dom";
import { type DOMImperativeFactory, useDOMImperativeHandle } from "expo/dom";
import { useRef } from "react";

/**
 * The editor that runs inside Expo's webview. Everything that crosses the bridge is JSON; functions arrive as async
 * native actions; the imperative handle takes JSON and returns `void` (reads are request/response through `onEvent`,
 * see `createSnapshotClient` in the screen).
 */
export default function RichEditor({
  ref,
  ...props
}: DomEditorWebProps & { ref: React.Ref<DOMImperativeFactory> }): React.JSX.Element {
  const inner = useRef<DomEditorHandle>(null);
  useDOMImperativeHandle(
    ref,
    () => ({
      focus: (where?: "start" | "end") => inner.current?.focus(where),
      blur: () => inner.current?.blur(),
      setContent: (json: Parameters<DomEditorHandle["setContent"]>[0]) =>
        inner.current?.setContent(json),
      insertBlock: (input: Parameters<DomEditorHandle["insertBlock"]>[0]) =>
        inner.current?.insertBlock(input),
      runCommand: (name: string, args?: Parameters<DomEditorHandle["runCommand"]>[1]) =>
        inner.current?.runCommand(name, args),
      requestSnapshot: (id: string) => inner.current?.requestSnapshot(id),
    }),
    [],
  );
  return <DomEditor ref={inner} {...props} />;
}
