import { isAllowedUrl } from "../schema/url-policy.ts";
import { detectSource } from "./clean/source.ts";
import { looksLikeMarkdown, looksLikeTsv, normalizeText, urlsOnly } from "./detect.ts";
import {
  type ClipboardPayload,
  PASTE_DEFAULTS,
  type PasteOptions,
  type PastePlan,
  type PasteTarget,
} from "./types.ts";

const byteLength = (s: string | undefined): number => (s ? s.length * 2 : 0); // upper bound without encoding the string

/** HTML that carries real content (text or a table), not just wrappers/images. */
export function htmlHasContent(html: string): boolean {
  return /<table\b/i.test(html) || html.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "") !== "";
}

/** HTML that adds no formatting to the plain text (`<meta><span>text</span>` wrappers VS Code/terminals produce). */
export function isTrivialHtml(html: string): boolean {
  return !/<(h[1-6]|ul|ol|li|table|blockquote|pre|strong|b|em|i|u|s|a|code|img|figure|details|hr)\b/i.test(
    html,
  );
}

// module-state-ok: immutable pattern, only used through RegExp.test (no `g` flag)
const IMAGE_URL = /\.(?:png|jpe?g|gif|webp|avif|bmp)(?:[?#].*)?$/i;

/** Every URL of a drop is an http(s) image the editor can show (EC-MED-04). */
function wantsImages(urls: readonly string[], target: PasteTarget, options: PasteOptions): boolean {
  return (
    options.imageUrls === "image" &&
    target.features.has("image") &&
    !target.plainOnly &&
    urls.every(
      (u) => IMAGE_URL.test(u) && /^https?:/i.test(u) && isAllowedUrl(u, { allowRelative: false }),
    )
  );
}

/** Plain text: derive it from HTML when the clipboard had none. */
const textOf = (p: ClipboardPayload): string =>
  p.text ?? (p.html ? p.html.replace(/<[^>]*>/g, "") : "");

/** The language VS Code reports for its `vscode-editor-data` flavor, if any. */
export function vscodeLanguage(data: string): string | null {
  try {
    const parsed: unknown = JSON.parse(data);
    const mode = (parsed as { mode?: unknown } | null)?.mode;
    return typeof mode === "string" && /^[a-z0-9_+#.-]{1,40}$/i.test(mode) && mode !== "plaintext"
      ? mode
      : null;
  } catch {
    return null;
  }
}

/** Plain text that is really URLs (links, or dropped images) or Markdown; `null` when it is just text. */
function planPlainText(
  payload: ClipboardPayload,
  text: string,
  target: PasteTarget,
  options: PasteOptions,
  origin: "paste" | "drop",
): PastePlan | null {
  const uris = payload.uriList
    ? payload.uriList.split(/\r?\n/).filter((l) => l !== "" && !l.startsWith("#"))
    : null;
  const urls = urlsOnly(text) ?? (uris && uris.length > 0 ? urlsOnly(uris.join("\n")) : null);
  if (urls && origin === "drop" && wantsImages(urls, target, options))
    return { kind: "images", urls };
  if (urls) return { kind: "links", urls };
  if (options.markdown === "auto" && looksLikeMarkdown(text))
    return { kind: "markdown", markdown: text };
  return null;
}

/**
 * Decide what a paste means (docs/internals/edge-cases.md §10): files → editor-native → VS Code → Markdown → HTML → plain text.
 * Pure: no DOM, no editor; the HTML is cleaned later by the executor.
 */
export function planPaste(
  payload: ClipboardPayload,
  target: PasteTarget,
  options: PasteOptions = PASTE_DEFAULTS,
  literal = false,
  origin: "paste" | "drop" = "paste",
): PastePlan {
  const size = Math.max(
    byteLength(payload.html),
    byteLength(payload.text),
    byteLength(payload.muharrir),
  );
  if (size > options.maxBytes * 2) return { kind: "too-large", bytes: size / 2 };
  const html = payload.html && htmlHasContent(payload.html) ? payload.html : undefined;
  if (payload.files && payload.files.length > 0 && !html)
    return { kind: "files", files: payload.files };
  if (target.plainOnly || literal) {
    const text = textOf(payload);
    return text === ""
      ? { kind: "none", reason: "empty" }
      : { kind: "text", text: normalizeText(text), tsv: false };
  }
  if (payload.muharrir) return { kind: "muharrir", json: payload.muharrir };
  const text = payload.text !== undefined ? normalizeText(payload.text) : undefined;
  if (payload.vscode && text && target.features.has("codeBlock"))
    return {
      kind: "code",
      code: text.replace(/\n$/, ""),
      language: vscodeLanguage(payload.vscode),
    };
  const plainHtml = html === undefined || isTrivialHtml(html);
  if (text !== undefined && plainHtml) {
    const inferred = planPlainText(payload, text, target, options, origin);
    if (inferred) return inferred;
  }
  if (html) return { kind: "html", html, source: detectSource(html), notes: [] };
  if (text !== undefined && text !== "") return { kind: "text", text, tsv: looksLikeTsv(text) };
  return { kind: "none", reason: "empty" };
}
