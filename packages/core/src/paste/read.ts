import { MUHARRIR_MIME } from "./slice-ops.ts";
import type { ClipboardPayload } from "./types.ts";

/** A payload plus the real `File` objects (kept separate so the planner only sees metadata). */
export interface ReadPayload {
  readonly payload: ClipboardPayload;
  readonly files: readonly File[];
}

const get = (dt: DataTransfer, type: string): string | undefined => {
  try {
    const value = dt.getData(type);
    return value === "" ? undefined : value;
  } catch {
    return undefined;
  }
};

/** Read every flavor we understand from a paste/drop `DataTransfer`. */
export function readDataTransfer(dt: DataTransfer): ReadPayload {
  const files = Array.from(dt.files ?? []);
  const html = get(dt, "text/html");
  const text = get(dt, "text/plain");
  const muharrir = get(dt, MUHARRIR_MIME);
  const vscode = get(dt, "vscode-editor-data");
  const uriList = get(dt, "text/uri-list");
  return {
    files,
    payload: {
      ...(html !== undefined ? { html } : {}),
      ...(text !== undefined ? { text } : {}),
      ...(muharrir !== undefined ? { muharrir } : {}),
      ...(vscode !== undefined ? { vscode } : {}),
      ...(uriList !== undefined ? { uriList } : {}),
      files: files.map((f) => ({ name: f.name, type: f.type, size: f.size })),
    },
  };
}

/** Which flavors a payload carries (for the `paste` event). */
export function kindsOf(payload: ClipboardPayload): string[] {
  const kinds: string[] = [];
  if (payload.muharrir) kinds.push("muharrir");
  if (payload.html) kinds.push("html");
  if (payload.text) kinds.push("text");
  if (payload.vscode) kinds.push("vscode");
  if (payload.uriList) kinds.push("uri-list");
  if (payload.files && payload.files.length > 0) kinds.push("files");
  return kinds;
}
