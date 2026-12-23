import {
  isRecord,
  type JSONObject,
  type JSONValue,
  type MuharrirEditor,
  MuharrirError,
} from "@muharrir/core";
import type { DomBlockInput, DomEditorHandle, DomEvent } from "./props.ts";

/** Commands the native side may run by name (read-only commands and anything needing non-JSON input are excluded). */
// module-state-ok: immutable allow-list
const RUNNABLE: ReadonlySet<string> = new Set([
  "toggleBold",
  "toggleItalic",
  "toggleUnderline",
  "toggleStrike",
  "toggleCode",
  "toggleHighlight",
  "toggleBulletList",
  "toggleOrderedList",
  "toggleTaskList",
  "toggleBlockquote",
  "toggleCodeBlock",
  "setParagraph",
  "setHeading",
  "setLink",
  "unsetLink",
  "insertText",
  "insertDate",
  "insertEmoji",
  "insertTable",
  "undo",
  "redo",
  "indentBlock",
  "outdentBlock",
  "moveBlockUp",
  "moveBlockDown",
  "duplicateBlock",
  "deleteSelection",
  "selectAll",
]);

/** Is `name` a command the handle will run? */
export function isRunnableCommand(name: string): boolean {
  return RUNNABLE.has(name);
}

/**
 * Build the imperative handle (`DomEditorHandle`) over an editor getter. Methods take JSON and return `void`; failures
 * become `error` events instead of exceptions (a throw inside the webview would be invisible to the native side).
 *
 * @example
 * useDOMImperativeHandle(ref, () => createDomHandle(() => editorRef.current, emit), []);
 * @since 1.0.0
 */
export function createDomHandle(
  getEditor: () => MuharrirEditor | null,
  emit: (event: DomEvent) => void,
): DomEditorHandle {
  const fail = (code: string, message: string, request: { requestId?: string } = {}): void =>
    emit({ name: "error", payload: { code, message, ...request } });
  /** `request`: the question this call answers; its failure is the answer. */
  const withEditor = (
    fn: (editor: MuharrirEditor) => void,
    request?: { requestId: string },
  ): void => {
    const editor = getEditor();
    if (!editor || editor.isDestroyed) {
      fail("E_DESTROYED", "The editor is not ready.", request);
      return;
    }
    try {
      fn(editor);
    } catch (error) {
      // TypeScript stops at the bridge: what arrives can be anything, and a throw in here reaches nobody.
      const code = error instanceof MuharrirError ? error.code : "E_INVALID_ARGUMENT";
      fail(code, error instanceof Error ? error.message : String(error), request);
    }
  };
  return {
    focus(where) {
      withEditor((e) => e.focus(where));
    },
    blur() {
      withEditor((e) => e.blur());
    },
    setContent(json) {
      withEditor((e) => {
        // Loading repairs what it can, and what is no document at all it "repairs" to an empty one: that is a loss.
        const document = isRecord(json) && json["type"] === "doc";
        if (!document || !e.setContent(json).ok) fail("E_SCHEMA", "The document was rejected.");
      });
    },
    insertBlock(input: DomBlockInput) {
      withEditor((e) => {
        const ids = e.blocks.insert(input, { endOf: "doc" });
        if (ids.length === 0) fail("E_INVALID_ARGUMENT", `Cannot insert a "${input.type}" block.`);
      });
    },
    runCommand(name, args = []) {
      if (!isRunnableCommand(name)) {
        fail("E_UNSUPPORTED", `Command "${name}" is not runnable.`);
        return;
      }
      withEditor((e) => {
        const command = e.commands[name as keyof typeof e.commands] as // as-ok: allow-listed name of a command
          | ((...a: readonly JSONValue[]) => boolean)
          | undefined;
        if (typeof command !== "function") {
          fail("E_UNSUPPORTED", `Unknown command "${name}".`);
          return;
        }
        command(...args);
      });
    },
    requestSnapshot(requestId) {
      withEditor(
        (e) => {
          const json: JSONObject = e.getJSON();
          emit({ name: "snapshot", payload: { requestId, json } });
        },
        { requestId },
      );
    },
  };
}
