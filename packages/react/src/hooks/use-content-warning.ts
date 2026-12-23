import type { Logger } from "@muharrir/core/lean";
import { useEffect, useRef } from "react";

const MESSAGE =
  "`content` changed but `documentKey` did not. The content prop is read once, when the editor is created; later values are ignored. " +
  "Set `documentKey` to open another document, call `editor.setContent()` to replace it, or hoist the content out of render " +
  "(an inline object literal is a new value on every render).";

/** `false` in production builds (bundlers replace `process.env.NODE_ENV`; hosts without `process` count as development). */
function isDevelopment(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process // as-ok: optional Node global
    ?.env;
  return env?.["NODE_ENV"] !== "production";
}

/**
 * EC-LOD-10: warn once (development only) when the `content` prop changes identity while `documentKey` stays the same,
 * because the editor ignores it. The message names the three ways out.
 */
export function useContentWarning(
  content: unknown,
  documentKey: string | number | undefined,
  logger: Logger | undefined,
): void {
  const first = useRef({ content, documentKey });
  const warned = useRef(false);
  useEffect(() => {
    const base = first.current;
    if (base.documentKey !== documentKey) {
      first.current = { content, documentKey }; // a new document: the new content is the baseline
      warned.current = false;
      return;
    }
    if (warned.current || content === base.content || !isDevelopment()) return;
    warned.current = true;
    if (logger) logger.warn(MESSAGE);
    // biome-ignore lint/suspicious/noConsole: a development-only warning must reach the developer without a configured logger
    else console.warn(`[muharrir] ${MESSAGE}`);
  }, [content, documentKey, logger]);
}
