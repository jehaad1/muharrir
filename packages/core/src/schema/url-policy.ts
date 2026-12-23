/** Options for {@link isAllowedUrl}. */
export interface UrlPolicy {
  /** Allowed schemes without the colon (default: http, https, mailto, tel). */
  readonly schemes?: readonly string[];
  /** Allow scheme-less URLs such as `/path`, `#anchor`, `?q`, `../x` (default true). */
  readonly allowRelative?: boolean;
  /** Also allow `data:image/(png|jpeg|gif|webp|avif);base64,…` (images only; never SVG). */
  readonly allowDataImages?: boolean;
}

const DEFAULT_SCHEMES: readonly string[] = ["http", "https", "mailto", "tel"];
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]*$/i;

/** Strip characters browsers ignore inside a URL scheme (`java\tscript:` bypass). */
function normalizeForScheme(url: string): string {
  let out = "";
  for (const ch of url) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0xad || code === 0x200b)
      continue;
    out += ch;
  }
  return out;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  colon: ":",
  tab: "\t",
  newline: "\n",
  lpar: "(",
  rpar: ")",
  sol: "/",
};

/**
 * Decode the character references an HTML parser would resolve inside an attribute (`&#x09;`, `&#58;`, `&colon;`):
 * a URL that only becomes `javascript:` after this step is an obfuscation attempt (EC-LNK-02).
 */
function decodeCharacterReferences(url: string): string {
  return url.replace(
    /&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));?/gi,
    (whole, hex, dec, name) => {
      const code = hex ? Number.parseInt(hex, 16) : dec ? Number(dec) : null;
      if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      return NAMED_ENTITIES[String(name).toLowerCase()] ?? whole;
    },
  );
}

/**
 * True when `url` is safe to store in `href`/`src` attributes under the policy.
 * @example
 * ```tsx
 * import { isAllowedUrl } from "@muharrir/core";
 *
 * isAllowedUrl("https://example.com"); // true
 * ```
 */
export function isAllowedUrl(url: string, policy: UrlPolicy = {}): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (trimmed === "") return false;
  // Defense in depth: the value must also be safe after character references are resolved.
  const decoded = decodeCharacterReferences(trimmed);
  if (decoded !== trimmed && !isAllowedUrl(decoded, policy)) return false;
  const norm = normalizeForScheme(trimmed);
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(norm);
  if (!match) {
    // A scheme-less URL whose first segment contains ":" is ambiguous (entity/char smuggling): refuse it.
    const firstSegment = norm.split(/[/?#]/, 1)[0] ?? "";
    return policy.allowRelative !== false && !norm.startsWith("//") && !firstSegment.includes(":");
  }
  const scheme = (match[1] ?? "").toLowerCase();
  if (scheme === "data") return policy.allowDataImages === true && DATA_IMAGE.test(trimmed);
  return (policy.schemes ?? DEFAULT_SCHEMES).includes(scheme);
}

// module-state-ok: immutable list of the attributes a browser follows or loads
const URL_ATTRS: ReadonlySet<string> = new Set([
  "href",
  "xlink:href",
  "src",
  "poster",
  "action",
  "formaction",
  "data",
]);

/**
 * Would this attribute run code? The last check before HTML is written, for blocks whose author did not check the
 * address: only script-carrying schemes are refused, a host's own `myapp:` is fine.
 */
export function isActiveUrl(attribute: string, value: string): boolean {
  if (!URL_ATTRS.has(attribute) || /^(?:https?:|[/#?.]|data:image\/)/i.test(value)) return false;
  return /^(?:javascript:|vbscript:|data:(?!(?:image|audio|video)\/))/i.test(
    normalizeForScheme(value),
  );
}

/**
 * Return `url` when allowed, otherwise `null` (the sanitizer used by attribute parsers).
 * @example
 * ```tsx
 * import { sanitizeUrl } from "@muharrir/core";
 *
 * sanitizeUrl("javascript:alert(1)"); // null
 * ```
 */
export function sanitizeUrl(url: unknown, policy: UrlPolicy = {}): string | null {
  return typeof url === "string" && isAllowedUrl(url, policy) ? url.trim() : null;
}
