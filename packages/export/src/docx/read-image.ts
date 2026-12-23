import type { JSONObject } from "@muharrir/core";
import { node } from "../node.ts";
import { elements, type XmlElement } from "../xml.ts";
import { COLUMN_PX, pixelSize } from "./image.ts";
import type { Pkg } from "./read-model.ts";

const EMU = 9525;
const MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/** The first element called `name` anywhere inside. */
export function find(el: XmlElement, name: string): XmlElement | undefined {
  if (el.name === name) return el;
  for (const c of elements(el)) {
    const hit = find(c, name);
    if (hit) return hit;
  }
  return undefined;
}

const round = (n: number, digits: number): number => Number(n.toFixed(digits));

/** An image part referenced by a drawing (or an old `w:pict`), or `null` (reported by the caller). */
export function imageOf(drawing: XmlElement, pkg: Pkg): JSONObject | null {
  const id = find(drawing, "blip")?.attrs["embed"] ?? find(drawing, "imagedata")?.attrs["id"];
  const rel = id ? pkg.rels.get(id) : undefined;
  if (!rel || rel.external) return null;
  const path = rel.target.startsWith("/")
    ? rel.target.slice(1)
    : `word/${rel.target}`.replace(/\/\.\//g, "/");
  const bytes = pkg.files.get(path);
  const mime = MIME[(path.split(".").pop() ?? "").toLowerCase()];
  if (!bytes || !mime) return null;
  let src = `docx-asset:${path}`;
  if (pkg.imagesAs === "data-uri") {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    src = `data:${mime};base64,${btoa(bin)}`;
  } else if (!pkg.assets.some((a) => a.src === src)) pkg.assets.push({ src, mime, bytes });
  const extent = find(drawing, "extent");
  const [cx, cy] = [Number(extent?.attrs["cx"]), Number(extent?.attrs["cy"])];
  const natural = pixelSize(bytes);
  const width = cx / EMU;
  // As wide as the file is: no width of its own. Otherwise its share of the text column, which is what the editor keeps.
  const own = width > 0 && Math.round(width) !== natural?.width;
  const ratio = cx > 0 && cy > 0 ? round(cx / cy, 4) : 0;
  const stretched =
    ratio > 0 && !(natural && Math.abs(ratio / (natural.width / natural.height) - 1) < 0.01);
  const about = find(drawing, "docPr");
  const title = about?.attrs["title"];
  return node("image", {
    src,
    alt: about?.attrs["descr"] ?? "",
    ...(title ? { title } : {}),
    ...(own ? { width: Math.min(100, Math.max(5, round((width / COLUMN_PX) * 100, 3))) } : {}),
    ...(stretched ? { aspectRatio: ratio } : {}),
  });
}
