import type { UploadKind } from "../../uploads/types.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Hand-drawn strokes of the mark per kind (24×24 viewBox, round caps): a picture, a film, a sound, and a page of another
 * site (an embedded board, document or map).
 */
export const MEDIA_MARKS: Readonly<
  Record<Exclude<UploadKind, "file"> | "page", readonly string[]>
> = {
  image: [
    "M4.5 7.2c0-1.6 1.2-2.8 2.8-2.8h9.5c1.6 0 2.8 1.2 2.8 2.8v9.6c0 1.6-1.2 2.8-2.8 2.8H7.3c-1.6 0-2.8-1.2-2.8-2.8Z",
    "M5 16.4l3.9-3.7c.6-.5 1.4-.5 2 0l1.6 1.5",
    "M13.6 15.3l1.3-1.2c.6-.5 1.4-.5 2 0l2.6 2.4",
    "M15.2 8.6a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0Z",
  ],
  video: [
    "M4.5 7.2c0-1.6 1.2-2.8 2.8-2.8h9.5c1.6 0 2.8 1.2 2.8 2.8v9.6c0 1.6-1.2 2.8-2.8 2.8H7.3c-1.6 0-2.8-1.2-2.8-2.8Z",
    "M10.4 9.3v5.4c0 .5.5.8.9.5l4-2.7c.4-.3.4-.8 0-1.1l-4-2.6c-.4-.3-.9 0-.9.5Z",
  ],
  audio: [
    "M9.5 17.2a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z",
    "M9.5 17.2V6.9c0-.5.3-.9.8-1l7.4-1.8c.6-.1 1.2.3 1.2 1v10",
    "M18.9 15.1a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z",
  ],
  page: [
    "M4.5 7.2c0-1.6 1.2-2.8 2.8-2.8h9.5c1.6 0 2.8 1.2 2.8 2.8v9.6c0 1.6-1.2 2.8-2.8 2.8H7.3c-1.6 0-2.8-1.2-2.8-2.8Z",
    "M4.8 8.6h14.4",
    "M8 12.4h5.2M8 15.4h8",
  ],
};

/** Pure: an svg of one of {@link MEDIA_MARKS} with the given class, hidden from assistive technology. */
export function drawnMark(
  doc: Document,
  kind: keyof typeof MEDIA_MARKS,
  className: string,
): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of MEDIA_MARKS[kind]) {
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/**
 * Pure: a name a person recognizes for broken media: its alternative text or title, else the file name in its address
 * (decoded, without the query). `null` when there is nothing better than an opaque address.
 */
export function failureName(attrs: Readonly<Record<string, unknown>>, src: string): string | null {
  for (const key of ["alt", "title"]) {
    const value = attrs[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  const path = src.split(/[?#]/, 1)[0] ?? "";
  const last = path.slice(path.lastIndexOf("/") + 1);
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // A broken escape: keep the raw segment.
  }
  // Only something that reads as a file name ("tide.webp"), never an id or an empty path.
  return /^[^.\s][^/]*\.[a-z0-9]{2,5}$/i.test(name) ? name : null;
}

/** What the failure box shows and does. */
export interface FailureBox {
  readonly kind: Exclude<UploadKind, "file">;
  readonly name: string | null;
  readonly message: string;
  readonly retry: string;
  readonly onRetry: () => void;
}

/**
 * The calm state of media that gave up loading (EC-MED-18): a drawn mark, the media's name, one line saying it did
 * not load, and "Try again". The node itself is never removed; the box goes when a later try succeeds.
 */
export function failureBox(doc: Document, box: FailureBox): HTMLElement {
  const root = doc.createElement("div");
  root.className = "muharrir-media__error";
  root.contentEditable = "false";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", box.name ? `${box.message}: ${box.name}` : box.message);
  const svg = drawnMark(doc, box.kind, "muharrir-media__error-mark");
  const text = doc.createElement("span");
  text.className = "muharrir-media__error-text";
  if (box.name) {
    const name = doc.createElement("span");
    name.className = "muharrir-media__error-name";
    name.dir = "auto";
    name.textContent = box.name;
    name.title = box.name;
    text.append(name);
  }
  const message = doc.createElement("span");
  message.className = "muharrir-media__error-message";
  message.textContent = box.message;
  text.append(message);
  const retry = doc.createElement("button");
  retry.type = "button";
  retry.className = "muharrir-media__retry";
  retry.textContent = box.retry;
  retry.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection in the editor
  retry.addEventListener("click", box.onRetry);
  root.append(svg, text, retry);
  return root;
}
