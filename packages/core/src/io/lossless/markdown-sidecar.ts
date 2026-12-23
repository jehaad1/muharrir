import type { JSONObject } from "../../internal/json.ts";
import { hashString } from "../../stores/hash.ts";

/** Result of looking for a sidecar in Markdown text. */
export interface SidecarSplit {
  /** The portable Markdown body (what a human or an external tool edits). */
  readonly body: string;
  /** `null` when the text has no sidecar block. */
  readonly sidecar: {
    /** The embedded canonical JSON, or `null` when it could not be read. */
    readonly json: JSONObject | null;
    /** The body still matches the hash recorded at export time (nothing edited it). */
    readonly intact: boolean;
    /** Why the sidecar could not be used (`corrupt`, `truncated`, `too-large`, `merge conflict`). */
    readonly problem: string | null;
  } | null;
}

const MARKER = "<!-- muharrir-sidecar v1";
const END = "-->";
/** A sidecar larger than this is ignored (a hostile file must not make an import allocate without bound). */
const MAX_SIDECAR_CHARS = 64 * 1024 * 1024;
const WRAP = 100;

/** Line endings and trailing blank lines are not edits: hash the body in a normal form. */
const normalizeBody = (body: string): string => body.replaceAll("\r\n", "\n").trimEnd();

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const bin = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Append the sidecar to a portable Markdown body: the canonical JSON as base64url inside an HTML comment (invisible
 * in every renderer, immune to `-->` inside the data) bound to the body by a hash. Edits to the body are detected on
 * import and trigger reconciliation instead of a blind restore (`docs/internals/fidelity.md`).
 */
export function writeSidecar(body: string, canonicalJson: JSONObject): string {
  const data = toBase64Url(new TextEncoder().encode(JSON.stringify(canonicalJson)));
  const lines: string[] = [];
  for (let i = 0; i < data.length; i += WRAP) lines.push(data.slice(i, i + WRAP));
  const head = `${MARKER} hash=${hashString(normalizeBody(body))} len=${data.length}`;
  return `${body.trimEnd()}\n\n${head}\n${lines.join("\n")}\n${END}\n`;
}

const DATA_LINE = /^[\w-]+$/;
/** A line git writes around the two sides of a merge conflict (`|||||||` with `diff3`). */
const CONFLICT_LINE = /^(?:<{7}|\|{7}|={7}|>{7})(?: |$)/;
/** A conflict with nothing left on either side once the sidecar's lines are gone. */
const EMPTY_CONFLICT = /^<{7}.*\n\s*(?:\|{7}.*\n\s*)?={7}\s*^>{7}.*$/gm;

/**
 * A merge that both sides changed leaves git's conflict lines inside the sidecar (EC-LSS-30). Returns the text of both
 * sides without any sidecar line, or `null` when no conflict touches a sidecar. A marker quoted in a code block is
 * followed by its own end, not by a conflict line, so it stays text.
 */
function conflictedBody(text: string): string | null {
  if (!text.includes("\n>>>>>>>")) return null;
  const lines = text.split(/\r?\n/);
  const isConflict = (i: number): boolean => CONFLICT_LINE.test(lines[i] ?? "");
  const cutHere = (i: number): boolean => {
    let j = i + 1;
    while (DATA_LINE.test(lines[j] ?? "")) j++;
    return isConflict(j);
  };
  const kept: string[] = [];
  let inside = false;
  let found = false;
  lines.forEach((line, i) => {
    if (line.startsWith(MARKER) && (inside || cutHere(i))) inside = found = true;
    else if (inside && line === END) inside = false;
    else {
      const next = lines[i + 1];
      const data =
        inside &&
        DATA_LINE.test(line) &&
        (line.length === WRAP || next === undefined || next === END || isConflict(i + 1));
      if (!data) kept.push(line);
    }
  });
  return found ? kept.join("\n").replace(EMPTY_CONFLICT, "").trimEnd() : null;
}

/**
 * Find and read the sidecar block (the LAST marker wins). Text written after it belongs to the body: people append to
 * the end of a file. Never throws.
 */
export function splitSidecar(text: string): SidecarSplit {
  const at = text.lastIndexOf(MARKER);
  if (at < 0) return { body: text, sidecar: null };
  const merged = conflictedBody(text);
  if (merged !== null)
    return { body: merged, sidecar: { json: null, intact: false, problem: "merge conflict" } };
  const before = text.slice(0, at).trimEnd();
  const rest = text.slice(at + MARKER.length);
  const headEnd = rest.indexOf("\n");
  const head = headEnd < 0 ? rest : rest.slice(0, headEnd);
  const hash = /\bhash=([0-9a-z]+)\b/.exec(head)?.[1];
  const len = Number(/\blen=(\d+)\b/.exec(head)?.[1]);
  const end = rest.indexOf(END, headEnd < 0 ? 0 : headEnd);
  // Without its end the block stops at the first line that is not data.
  const cut = /\n(?![\w-]*(?:\r?\n|$))[\s\S]*/.exec(headEnd < 0 ? "" : rest.slice(headEnd));
  const after = (end < 0 ? (cut?.[0] ?? "") : rest.slice(end + END.length)).trim();
  const body = after ? `${before}\n\n${after}` : before;
  const problem = (p: string): SidecarSplit => ({
    body,
    sidecar: { json: null, intact: false, problem: p },
  });
  if (!hash || !Number.isInteger(len)) return problem("corrupt");
  if (len > MAX_SIDECAR_CHARS) return problem("too-large");
  if (headEnd < 0 || end < 0) return problem("truncated");
  const data = rest.slice(headEnd, end).replace(/\s+/g, "");
  if (data.length !== len) return problem(data.length < len ? "truncated" : "corrupt");
  if (!/^[A-Za-z0-9_-]*$/.test(data)) return problem("corrupt");
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromBase64Url(data)));
  } catch {
    return problem("corrupt");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) return problem("corrupt");
  const intact = hashString(normalizeBody(body)) === hash;
  return { body, sidecar: { json: json as JSONObject, intact, problem: null } }; // as-ok: checked to be a plain object
}
