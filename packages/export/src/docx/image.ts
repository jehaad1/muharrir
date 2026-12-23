import { type DocNode, num, str } from "../node.ts";
import { esc } from "../xml.ts";
import type { Ctx } from "./context.ts";

/** Width of the text column in px: what an image width in percent is a percentage of. */
export const COLUMN_PX = 600;
const EMU = 9525;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Bytes and type of a `data:` image. */
export function dataUri(src: string): { bytes: Uint8Array; mime: string } | null {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(src);
  if (!m?.[1] || !m[2]) return null;
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, mime: m[1].toLowerCase() };
  } catch {
    return null;
  }
}

/** The pixel size a PNG, GIF or JPEG file says it has (`null`: another format, or a damaged header). */
export function pixelSize(bytes: Uint8Array): Size | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = (width: number, height: number): Size | null =>
    width > 0 && height > 0 ? { width, height } : null;
  if (v.byteLength >= 24 && v.getUint32(0) === 0x89504e47)
    return size(v.getUint32(16), v.getUint32(20));
  if (v.byteLength >= 10 && v.getUint32(0) === 0x47494638)
    return size(v.getUint16(6, true), v.getUint16(8, true));
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 <= v.byteLength; ) {
    if (v.getUint8(at) !== 0xff) return null;
    const marker = v.getUint8(at + 1);
    // Start-of-frame markers hold the size; C4, C8 and CC are tables.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return size(v.getUint16(at + 7), v.getUint16(at + 5));
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}

/** Print size of an image node: its share of the column, else its natural size, never wider than the column. */
export function imageSize(node: DocNode, asset: Partial<Size>, bytes: Uint8Array): Size {
  const { attrs } = node;
  const file = pixelSize(bytes);
  const natural = {
    width: num(attrs["naturalWidth"], asset.width ?? file?.width ?? 400),
    height: num(attrs["naturalHeight"], asset.height ?? file?.height ?? 0),
  };
  const ratio = num(
    attrs["aspectRatio"],
    natural.height > 0 ? natural.width / natural.height : 1 / 0.6,
  );
  const percent = attrs["align"] === "full" ? 100 : num(attrs["width"], 0);
  const width = Math.min(COLUMN_PX, percent > 0 ? (COLUMN_PX * percent) / 100 : natural.width);
  return { width: Math.max(1, width), height: Math.max(1, width / ratio) };
}

/** A DrawingML inline picture for an embedded image part. */
export function drawingXml(ctx: Ctx, relId: string, size: Size, node: DocNode): string {
  const id = ctx.nextDrawing++;
  const [cx, cy] = [Math.round(size.width * EMU), Math.round(size.height * EMU)];
  const title = str(node.attrs["title"]);
  const about = `id="${id}" name="Picture ${id}" descr="${esc(str(node.attrs["alt"]))}"${title ? ` title="${esc(title)}"` : ""}`;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr ${about}/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr ${about}/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}
