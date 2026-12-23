import { MuharrirError } from "../../internal/errors.ts";
import type { JSONObject } from "../../internal/json.ts";
import { hashString } from "../../stores/hash.ts";

/** Result of importing lossless HTML. */
export interface LosslessHtmlImport {
  /** The embedded canonical JSON, when the visible HTML is unchanged since export. */
  readonly json: JSONObject | null;
  /** `true` ⇒ exact restore. `false` ⇒ the HTML was edited (or has no payload): parse the visible `body` instead. */
  readonly exact: boolean;
  /** Visible HTML (for parsing when not exact). */
  readonly body: string;
}

const OPEN = '<article data-muharrir-doc="1"';
const SCRIPT_RE =
  /<script type="application\/muharrir\+json">([\s\S]*?)<\/script>\s*<\/article>\s*$/;
const HASH_RE = /data-muharrir-hash="([0-9a-z]+)"/;

function escapeJsonForScript(json: string): string {
  return json
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

/**
 * Self-contained HTML that renders anywhere AND re-imports exactly: the visible semantic markup plus the canonical
 * JSON payload bound to it by a hash. Editing the visible HTML invalidates the binding (reported, never silently trusted).
 * @example
 * ```tsx
 * import { exportHtmlLossless, importHtmlLossless } from "@muharrir/core";
 *
 * const html = exportHtmlLossless(editor.getJSON(), editor.getHTML());
 * importHtmlLossless(html); // the same document, ids included
 * ```
 */
export function exportHtmlLossless(json: JSONObject, bodyHtml: string): string {
  const attrs = (json["attrs"] ?? {}) as { dir?: unknown; lang?: unknown };
  const dir = typeof attrs.dir === "string" && attrs.dir !== "auto" ? ` dir="${attrs.dir}"` : "";
  const lang = typeof attrs.lang === "string" ? ` lang="${attrs.lang}"` : "";
  const payload = escapeJsonForScript(JSON.stringify(json));
  return `${OPEN} data-muharrir-hash="${hashString(bodyHtml)}"${dir}${lang}>${bodyHtml}<script type="application/muharrir+json">${payload}</script></article>`;
}

/** Inspect lossless HTML: decide whether the embedded payload may be trusted for an exact restore. */
export function importHtmlLossless(html: string): LosslessHtmlImport {
  const trimmed = html.trim();
  if (!trimmed.startsWith(OPEN)) return { json: null, exact: false, body: html };
  const script = SCRIPT_RE.exec(trimmed);
  const hash = HASH_RE.exec(trimmed.slice(0, trimmed.indexOf(">") + 1))?.[1];
  const bodyStart = trimmed.indexOf(">") + 1;
  if (!script || !hash || script.index === undefined)
    return { json: null, exact: false, body: trimmed.slice(bodyStart) };
  const body = trimmed.slice(bodyStart, script.index);
  let json: JSONObject | null = null;
  try {
    json = JSON.parse(script[1] ?? "") as JSONObject;
  } catch {
    throw new MuharrirError("E_SCHEMA", "The embedded Muharrir payload is not valid JSON.");
  }
  return { json: hashString(body) === hash ? json : null, exact: hashString(body) === hash, body };
}
