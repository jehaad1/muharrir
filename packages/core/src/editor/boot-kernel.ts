import type { Logger } from "../internal/env.ts";
import { toMuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import {
  createKernel,
  type EditorState,
  type Kernel,
  type KernelExtension,
} from "../kernel/index.ts";
import { type Compiled, compile } from "./compile.ts";
import type { GuardState } from "./mode-guard.ts";
import type { EditorOptions } from "./types.ts";

const EMPTY_DOC: JSONObject = { type: "doc", content: [{ type: "paragraph" }] };

/** Inputs of {@link bootKernel}. */
export interface BootInputs {
  readonly options: EditorOptions;
  readonly compiled: Compiled;
  readonly guard: GuardState;
  readonly content: JSONObject;
  readonly editable: boolean;
  /** Engine extensions Muharrir adds around the features (mode guard, highlights, clipboard). */
  readonly extras: readonly KernelExtension[];
  readonly attributes: (state: EditorState) => Readonly<Record<string, string>>;
  readonly logger: Logger;
}

/**
 * Create the engine instance. When it fails to start (a feature throws on this content/schema) the editor enters
 * **safe mode**: features are disabled, it is read-only, and the original content stays extractable (`docs/internals/architecture.md`).
 */
export function bootKernel(i: BootInputs): { kernel: Kernel; safeMode: boolean } {
  const { options, compiled, guard } = i;
  try {
    return {
      safeMode: false,
      kernel: createKernel({
        extensions: [...compiled.extensions, ...i.extras],
        content: i.content,
        editable: i.editable,
        element: options.element ?? null,
        inputRules: compiled.env.document !== null,
        attributes: i.attributes,
      }),
    };
  } catch (error) {
    guard.mode = "readOnly";
    const fallback = compile({
      preset: "none",
      ...(options.document !== undefined ? { document: options.document } : {}),
    });
    const kernel = createKernel({
      extensions: [...fallback.extensions, ...i.extras],
      content: EMPTY_DOC,
      editable: false,
      element: options.element ?? null,
      attributes: i.attributes,
    });
    const muharrirError = toMuharrirError(error, "E_FEATURE");
    i.logger.error("Editor failed to start; entering safe mode", muharrirError);
    options.onError?.(muharrirError);
    return { kernel, safeMode: true };
  }
}
