import { lazyChunk } from "../../internal/lazy-marks.ts";
import type { cleanPastedHtml } from "./index.ts";

/** The HTML cleaner (Word, Docs, Sheets, the web): about 6 KB gz that only a paste of foreign HTML needs. */
export type HtmlCleaner = typeof cleanPastedHtml;

/** The cleaner's chunk, fetched once for every editor (a failed fetch is asked again by the next paste). */
const cleaner = /* @__PURE__ */ lazyChunk(() => import("./index.ts"));

/**
 * The HTML cleaner when its chunk is already here, else `null` (the paste then waits for {@link loadHtmlCleaner}).
 *
 * @example
 * const clean = htmlCleaner(); // null until loaded
 * @since 1.0.0
 */
export function htmlCleaner(): HtmlCleaner | null {
  return cleaner.peek()?.cleanPastedHtml ?? null;
}

/**
 * Load the HTML cleaner's chunk (once). Editors ask for it when the browser is idle after mounting, so a paste
 * normally finds it ready; a paste that comes first waits for it and is applied when it arrives.
 *
 * @example
 * await loadHtmlCleaner();
 * @since 1.0.0
 */
export function loadHtmlCleaner(): Promise<HtmlCleaner> {
  return cleaner.load().then((m) => m.cleanPastedHtml);
}
