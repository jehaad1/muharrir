import { MuharrirError } from "../internal/errors.ts";
import { isRecord, type JSONObject } from "../internal/json.ts";
import type { ContentEngine, Exported } from "../io/content-engine.ts";
import type { Policy, PolicyGuard } from "./policy.ts";

/** The editor's readable exports. */
export interface EditorExports {
  getHTML(): string;
  getMarkdown(options?: { strict?: boolean; sidecar?: boolean }): Exported;
  getText(): string;
}

/** Attributes that identify or locate something: masking them would break the export without hiding a word. */
const KEPT = /^(?:id|src|type)$|Id$/;

const textOf = (nodes: readonly unknown[]): string | null =>
  nodes.length > 0 && nodes.every((n) => isRecord(n) && n["type"] === "text")
    ? nodes.map((n) => String((n as JSONObject)["text"])).join("") // as-ok: checked to be text nodes
    : null;

/**
 * A copy of `doc` with every text and attribute passed through `redact`, and how many places changed. A match that
 * runs across formatting (`ada@` bold, `example.com` not) is masked too: that run of text then loses its formatting.
 * The editor does this itself for HTML, Markdown and text; use it before an export you make from `getJSON()` (DOCX).
 *
 * @example
 * await toDocx(redactDoc(editor.getJSON(), (text) => policy.redact?.(text, "export") ?? text).json);
 * @since 1.1.0
 */
export function redactDoc(
  doc: JSONObject,
  redact: (text: string) => string,
): { readonly json: JSONObject; readonly count: number } {
  let count = 0;
  const mask = (text: string): string => {
    const out = redact(text);
    if (out !== text) count++;
    return out;
  };
  const walk = (value: unknown, key: string): unknown => {
    if (typeof value === "string") return KEPT.test(key) ? value : mask(value);
    if (Array.isArray(value)) {
      const items = value.map((v) => walk(v, key));
      const before = key === "content" ? textOf(value) : null;
      if (before === null) return items;
      const whole = redact(before);
      if (whole === textOf(items)) return items;
      count++;
      return whole ? [{ type: "text", text: whole }] : [];
    }
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
  };
  return { json: walk(doc, "") as JSONObject, count }; // as-ok: same shape, strings masked
}

/** Exports behind the host's policy: it may refuse them, and whatever `redact` masks never leaves (EC-LSS-26). */
export function createExports(options: {
  readonly engine: ContentEngine;
  readonly guard: PolicyGuard;
  readonly policy: Policy | undefined;
  json(): JSONObject;
}): EditorExports {
  const { engine, guard, policy } = options;
  const open = (format: string): { json: JSONObject; count: number } => {
    const source = options.json();
    const out = policy?.redact
      ? redactDoc(source, (text) => guard.redact(text, "export"))
      : { json: source, count: 0 };
    const decision = guard.check({
      action: "export",
      detail: format,
      ...(out.count > 0 ? { redacted: out.count } : {}),
    });
    if (decision !== true)
      throw new MuharrirError("E_POLICY", decision.deny, { action: "export", format });
    return out;
  };
  return {
    getHTML: () => engine.toHTML(open("html").json),
    getText: () => engine.toText(open("text").json),
    getMarkdown(o = {}) {
      const { json, count } = open("markdown");
      const out = engine.toMarkdown(json, o);
      if (count === 0) return out;
      // An intended loss, but a loss: the report says so.
      const losses = [
        ...out.report.losses,
        { kind: "node" as const, type: "text", attrs: ["redacted"], count },
      ];
      return { ...out, report: { ...out.report, losses } };
    },
  };
}
