import { sanitizeUrl, type UrlPolicy } from "../../schema/url-policy.ts";

/** The four media block kinds. */
export type MediaKind = "image" | "video" | "audio" | "file";
/** Media alignment inside the content column. */
export type MediaAlign = "start" | "center" | "end" | "full";

/** Attributes every media block carries (`docs/internals/schema.md §4.7`). */
export interface MediaBaseAttrs {
  readonly id: string | null;
  /** `null` while an upload is in flight (or interrupted). */
  readonly src: string | null;
  readonly align: MediaAlign | null;
  /** Percent of the container, 5–100; `null` = natural size capped to the container. */
  readonly width: number | null;
  /** Width / height, stored to avoid layout shift. */
  readonly aspectRatio: number | null;
  /** Set while an upload is in flight; ties the node to the `UploadManager`. */
  readonly uploadId: string | null;
}
/** Image attributes. */
export interface ImageAttrs extends MediaBaseAttrs {
  readonly alt: string | null;
  readonly title: string | null;
  readonly naturalWidth: number | null;
  readonly naturalHeight: number | null;
  readonly blurhash: string | null;
}
/** Video attributes. */
export interface VideoAttrs extends MediaBaseAttrs {
  readonly poster: string | null;
  readonly controls: boolean | null;
  readonly autoplay: boolean | null;
  readonly loop: boolean | null;
  readonly muted: boolean | null;
}
/** Audio attributes. */
export interface AudioAttrs {
  readonly id: string | null;
  readonly src: string | null;
  readonly uploadId: string | null;
  readonly align: MediaAlign | null;
  readonly title: string | null;
}
/** File attachment attributes. */
export interface FileAttrs {
  readonly id: string | null;
  readonly src: string | null;
  readonly uploadId: string | null;
  /** Display name (as the user knows it; NFC is NOT applied — never rewrite user text). */
  readonly name: string;
  readonly size: number | null;
  readonly mime: string | null;
}

/** Options shared by the media features. */
export interface MediaOptions {
  /** URL schemes accepted in `src` (relative URLs are always accepted). `blob:` is only meaningful while uploading. */
  readonly schemes: readonly string[];
  /** Accept `data:image/*;base64` sources (images only; off by default: documents should not embed bytes). */
  readonly allowDataImages: boolean;
  /**
   * Alternative text is mandatory for images (`EC-MED-21`): the media tools open the alt field when an image without
   * one is selected, the accessibility lint marks the finding as required, and only the "decorative" toggle (an empty
   * `alt`) lets an image go without text. Documents are never rejected: existing content loads as it is.
   */
  readonly requireAlt: boolean;
}

/** Defaults of the media features' options. */
// module-state-ok: immutable defaults
export const MEDIA_DEFAULTS: MediaOptions = {
  schemes: ["https", "http", "blob"],
  allowDataImages: false,
  requireAlt: false,
};

// module-state-ok: immutable lookup
const ALIGNS: readonly string[] = ["start", "center", "end", "full"];
const UPLOAD_ID = /^[A-Za-z0-9_-]{6,40}$/;
const MAX_TEXT = 2000;

const text = (v: unknown, max = MAX_TEXT): string | null =>
  typeof v === "string" && v !== "" ? v.slice(0, max) : null;
const finite = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** URL policy of a media feature's options. */
export const policyOf = (o: Readonly<MediaOptions>, images: boolean): UrlPolicy => ({
  schemes: o.schemes,
  allowRelative: true,
  allowDataImages: images && o.allowDataImages,
});

/** Clean the attributes every media block shares. */
export function sanitizeBase(
  a: Readonly<Record<string, unknown>>,
  policy: UrlPolicy,
): Record<string, unknown> {
  const width = finite(a["width"]);
  const ratio = finite(a["aspectRatio"]);
  const upload = typeof a["uploadId"] === "string" && UPLOAD_ID.test(a["uploadId"]);
  return {
    ...a,
    src: sanitizeUrl(typeof a["src"] === "string" ? a["src"].slice(0, 8192) : null, policy),
    align: typeof a["align"] === "string" && ALIGNS.includes(a["align"]) ? a["align"] : null,
    // Clamped, never rounded: values round-trip exactly (EC-LSS-11); the resize gesture rounds what it produces.
    width: width === null ? null : Math.min(100, Math.max(5, width)),
    aspectRatio: ratio === null || ratio <= 0.05 || ratio > 20 ? null : ratio,
    uploadId: upload ? a["uploadId"] : null,
  };
}

const dimension = (v: unknown): number | null => {
  const n = finite(v);
  return n !== null && Number.isInteger(n) && n > 0 && n <= 100_000 ? n : null;
};

/** Image attribute sanitizer. */
export function sanitizeImage(
  a: Readonly<Record<string, unknown>>,
  policy: UrlPolicy,
): Record<string, unknown> {
  return {
    ...sanitizeBase(a, policy),
    // An empty string is meaningful (a decorative image, `alt=""`): keep it distinct from "no alt yet" (null).
    alt: typeof a["alt"] === "string" ? a["alt"].slice(0, MAX_TEXT) : null,
    title: text(a["title"]),
    naturalWidth: dimension(a["naturalWidth"]),
    naturalHeight: dimension(a["naturalHeight"]),
    blurhash:
      typeof a["blurhash"] === "string" && /^[\w#$%*+,\-.:;=?@[\]^{|}~]{6,128}$/.test(a["blurhash"])
        ? a["blurhash"]
        : null,
  };
}

/** Video attribute sanitizer (autoplay is only honored together with `muted`, as browsers require). */
export function sanitizeVideo(
  a: Readonly<Record<string, unknown>>,
  policy: UrlPolicy,
): Record<string, unknown> {
  const muted = bool(a["muted"]);
  return {
    ...sanitizeBase(a, policy),
    poster: sanitizeUrl(typeof a["poster"] === "string" ? a["poster"].slice(0, 8192) : null, {
      ...policy,
      allowDataImages: false,
    }),
    controls: bool(a["controls"]),
    autoplay: bool(a["autoplay"]) === true && muted === true ? true : null,
    loop: bool(a["loop"]),
    muted,
  };
}

/** Audio attribute sanitizer. */
export function sanitizeAudio(
  a: Readonly<Record<string, unknown>>,
  policy: UrlPolicy,
): Record<string, unknown> {
  const base = sanitizeBase({ ...a, width: null, aspectRatio: null }, policy);
  return { ...base, title: text(a["title"], 500) };
}

/** File attribute sanitizer. */
export function sanitizeFile(
  a: Readonly<Record<string, unknown>>,
  policy: UrlPolicy,
): Record<string, unknown> {
  const base = sanitizeBase({ ...a, width: null, aspectRatio: null, align: null }, policy);
  const size = finite(a["size"]);
  return {
    ...base,
    name: typeof a["name"] === "string" ? a["name"].slice(0, 500) : "",
    size: size !== null && size >= 0 ? Math.floor(size) : null,
    mime:
      typeof a["mime"] === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(a["mime"]) ? a["mime"] : null,
  };
}

/**
 * Apply attribute changes as `AttrStep`s: unlike `setNodeMarkup` this keeps a node selection on the block (the media
 * tools stay open) and updates the DOM in place.
 */
export function setAttrs(
  tr: { setNodeAttribute(pos: number, name: string, value: unknown): unknown },
  pos: number,
  before: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
): void {
  for (const [name, value] of Object.entries(next))
    if (before[name] !== value) tr.setNodeAttribute(pos, name, value);
}
