import { isBlockId } from "../ids/generate.ts";
import { isRecord, type JSONObject, jsonEqual } from "../internal/json.ts";
import { Fragment, type MarkType, type NodeType, type Schema } from "../kernel/index.ts";
import type { MarkAttrSanitizer, NodeAttrSanitizer } from "../registry/types.ts";
import {
  sanitizeAlign,
  sanitizeColor,
  sanitizeDir,
  sanitizeIndent,
  sanitizeLang,
  sanitizeLineHeight,
} from "./attrs.ts";
import { CURRENT_SCHEMA_VERSION } from "./constants.ts";
import type { Issue } from "./issues.ts";
import { DEFAULT_LIMITS, type Limits } from "./limits.ts";
import { stripUnrepresentable } from "./text-chars.ts";

/** Sanitizers aggregated from features. */
export interface Sanitizers {
  readonly nodes: ReadonlyMap<string, NodeAttrSanitizer>;
  readonly marks: ReadonlyMap<string, MarkAttrSanitizer>;
}

/** Context for {@link normalizeDoc}. */
export interface NormalizeContext {
  readonly schema: Schema;
  readonly sanitizers: Sanitizers;
  readonly limits?: Limits;
  /** When given, missing/invalid/duplicate block ids are (re)assigned during normalization (O(n), no transactions). */
  readonly newId?: () => string;
}

/** Result of normalization. */
export interface NormalizeResult {
  readonly json: JSONObject;
  readonly issues: readonly Issue[];
  /** True when limits were hit and content was truncated. */
  readonly truncated: boolean;
}

/** Checks of the attributes that many nodes share. */
export const GENERIC: Readonly<Record<string, (value: unknown) => unknown>> = {
  id: (v) => (typeof v === "string" && isBlockId(v) ? v : null),
  dir: sanitizeDir,
  textAlign: sanitizeAlign,
  textColor: sanitizeColor,
  backgroundColor: sanitizeColor,
  indent: sanitizeIndent,
  lineHeight: sanitizeLineHeight,
  lang: sanitizeLang,
};

const LANG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

interface State {
  readonly ctx: NormalizeContext;
  readonly limits: Limits;
  readonly issues: Issue[];
  readonly seenIds: Set<string>;
  blocks: number;
  truncated: boolean;
}

function issue(
  state: State,
  severity: Issue["severity"],
  code: string,
  message: string,
  path: string,
): void {
  if (state.issues.length < 500) state.issues.push({ severity, code, message, path });
}

function cleanAttrs(
  state: State,
  type: NodeType | MarkType,
  raw: unknown,
  path: string,
  sanitizer: ((a: Readonly<Record<string, unknown>>) => Record<string, unknown> | null) | undefined,
): Record<string, unknown> | null {
  const specs = type.spec.attrs ?? {};
  const input = isRecord(raw) ? raw : {};
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    // Own properties only: `__proto__`, `constructor` & co. exist on every object and are never attributes.
    if (!Object.hasOwn(specs, key)) {
      issue(
        state,
        "info",
        "unknown-attr",
        `Dropped unknown attribute "${key}" on "${type.name}".`,
        path,
      );
      continue;
    }
    const generic = Object.hasOwn(GENERIC, key) ? GENERIC[key] : undefined;
    kept[key] = generic ? generic(value) : value;
  }
  const cleaned = sanitizer ? sanitizer(kept) : kept;
  if (cleaned) reportChanged(state, type, input, cleaned, path);
  return cleaned;
}

/** EC-LOD-03: an attribute the sanitizer clamped, defaulted or dropped is reported, never silent. */
function reportChanged(
  state: State,
  type: NodeType | MarkType,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  path: string,
): void {
  for (const [key, was] of Object.entries(before))
    if (was != null && typeof was !== "object" && !Object.is(was, after[key]))
      issue(state, "info", "invalid-attr", `Adjusted ${type.name}.${key}.`, path);
}

/**
 * Resolve marks that cannot coexist (`excludes`: inline code excludes every other mark, sub/superscript exclude each
 * other) the way ProseMirror's `Mark.addToSet` does, in document order — a later mark replaces what it excludes and is
 * itself dropped when an existing one excludes it. Without this, one `**\`x\`**` made the WHOLE document fail validation.
 */
function applyExclusions(state: State, marks: JSONObject[], path: string): JSONObject[] {
  const kept: JSONObject[] = [];
  const note = (a: string, b: string): void =>
    issue(
      state,
      "info",
      "mark-excluded",
      `Mark "${a}" cannot be combined with "${b}" and was removed.`,
      path,
    );
  for (const mark of marks) {
    const type = state.ctx.schema.marks[String(mark["type"])];
    if (!type) continue;
    // Same order of decisions as `Mark.addToSet`: what the new mark excludes goes; a surviving existing mark that
    // excludes the new one rejects it.
    let rejected = false;
    for (let i = 0; i < kept.length; i++) {
      const other = state.ctx.schema.marks[String(kept[i]?.["type"])];
      if (!other) continue;
      if (type.excludes(other)) {
        if (other !== type) note(other.name, type.name);
        kept.splice(i--, 1);
      } else if (other.excludes(type)) {
        note(type.name, other.name);
        rejected = true;
        break;
      }
    }
    if (!rejected) kept.push(mark);
  }
  return kept;
}

function normalizeText(
  state: State,
  node: JSONObject,
  path: string,
  parent: NodeType,
): JSONObject | null {
  const rawText = node["text"];
  if (typeof rawText !== "string" || rawText === "") return null;
  const stripped = stripUnrepresentable(rawText);
  if (stripped.removed > 0)
    issue(
      state,
      "warn",
      "invalid-text-chars",
      `Removed ${stripped.removed} character(s) that cannot be represented safely (lone surrogate or control character).`,
      path,
    );
  const text = stripped.text;
  if (text === "") return null;
  const marks: JSONObject[] = [];
  if (Array.isArray(node["marks"])) {
    for (const [i, raw] of (node["marks"] as unknown[]).entries()) {
      if (!isRecord(raw) || typeof raw["type"] !== "string") continue;
      const markType = state.ctx.schema.marks[raw["type"]];
      const mpath = `${path}/marks/${i}`;
      if (!markType) {
        issue(state, "warn", "unknown-mark", `Dropped unknown mark "${raw["type"]}".`, mpath);
        continue;
      }
      if (!parent.allowsMarkType(markType)) {
        issue(
          state,
          "info",
          "mark-not-allowed",
          `Mark "${markType.name}" is not allowed in "${parent.name}".`,
          mpath,
        );
        continue;
      }
      const attrs = cleanAttrs(
        state,
        markType,
        raw["attrs"],
        mpath,
        state.ctx.sanitizers.marks.get(markType.name),
      );
      if (attrs === null) {
        issue(
          state,
          "warn",
          "mark-rejected",
          `Mark "${markType.name}" had invalid attributes and was removed.`,
          mpath,
        );
        continue;
      }
      marks.push(
        Object.keys(attrs).length > 0
          ? { type: markType.name, attrs: attrs as never }
          : { type: markType.name },
      );
    }
  }
  const resolved = applyExclusions(state, marks, path);
  const order = Object.keys(state.ctx.schema.marks); // schema order == mark rank
  resolved.sort((a, b) => order.indexOf(String(a["type"])) - order.indexOf(String(b["type"])));
  return resolved.length > 0 ? { type: "text", text, marks: resolved } : { type: "text", text };
}

function assignId(state: State, attrs: Record<string, unknown>, path: string): void {
  const id = attrs["id"];
  if (typeof id === "string" && isBlockId(id) && !state.seenIds.has(id)) {
    state.seenIds.add(id);
    return;
  }
  if (!state.ctx.newId) return;
  if (id !== null && id !== undefined)
    issue(state, "info", "id-repaired", "Replaced an invalid or duplicate block id.", path);
  let fresh = state.ctx.newId();
  while (state.seenIds.has(fresh)) fresh = state.ctx.newId();
  state.seenIds.add(fresh);
  attrs["id"] = fresh;
}

function normalizeNode(
  state: State,
  raw: unknown,
  path: string,
  parent: NodeType,
  depth: number,
): JSONObject[] {
  if (!isRecord(raw) || typeof raw["type"] !== "string") {
    issue(state, "warn", "invalid-node", "Dropped a malformed node.", path);
    return [];
  }
  if (raw["type"] === "text") {
    const t = normalizeText(state, raw as JSONObject, path, parent);
    return t ? [t] : [];
  }
  if (depth > state.limits.maxDepth) {
    issue(
      state,
      "error",
      "max-depth",
      `Nesting deeper than ${state.limits.maxDepth} was dropped.`,
      path,
    );
    state.truncated = true;
    return [];
  }
  const type = state.ctx.schema.nodes[raw["type"]];
  const children = Array.isArray(raw["content"]) ? (raw["content"] as unknown[]) : [];
  if (!type) {
    issue(
      state,
      "warn",
      "unknown-node",
      `Unknown node "${raw["type"]}"; its content was kept where possible.`,
      path,
    );
    return children.flatMap((c, i) =>
      normalizeNode(state, c, `${path}/content/${i}`, parent, depth),
    );
  }
  if (type.isBlock && ++state.blocks > state.limits.maxBlocks) {
    // Reported once, also when blocks were already lost to the depth limit (EC-LSS-20).
    if (state.blocks === state.limits.maxBlocks + 1)
      issue(
        state,
        "error",
        "max-blocks",
        `Document exceeds ${state.limits.maxBlocks} blocks; truncated.`,
        path,
      );
    state.truncated = true;
    return [];
  }
  const attrs =
    cleanAttrs(state, type, raw["attrs"], path, state.ctx.sanitizers.nodes.get(type.name)) ?? {};
  if (type.spec.attrs && "id" in type.spec.attrs) assignId(state, attrs, path);
  const normalizedChildren = children.flatMap((c, i) =>
    normalizeNode(state, c, `${path}/content/${i}`, type, depth + 1),
  );
  const fitted = fitChildren(state, type, normalizedChildren, path);
  if (fitted === null) return [];
  const out: JSONObject = { type: type.name };
  if (Object.keys(attrs).length > 0) out["attrs"] = attrs as never;
  if (fitted.length > 0) out["content"] = fitted;
  return [out];
}

/** Make `children` satisfy `type`'s content expression (wrap, fill, or drop); `null` when impossible. */
function fitChildren(
  state: State,
  type: NodeType,
  children: JSONObject[],
  path: string,
): JSONObject[] | null {
  if (type.isLeaf) return [];
  const out: JSONObject[] = [];
  let match = type.contentMatch;
  for (const child of children) {
    const childType = state.ctx.schema.nodes[String(child["type"])];
    if (!childType) continue;
    let next = match.matchType(childType);
    let candidate = child;
    if (!next) {
      const wrapping = match.findWrapping(childType);
      if (wrapping && wrapping.length > 0) {
        // The wrapper may need more than this child (a second column, the body of a toggle): complete it too, or the
        // whole document would fail validation for one stray part.
        candidate = wrapping.reduceRight<JSONObject>(
          (acc, wt) => ({ type: wt.name, content: fitChildren(state, wt, [acc], path) ?? [acc] }),
          child,
        );
        const first = wrapping[0];
        next = first ? match.matchType(first) : null;
        issue(
          state,
          "info",
          "wrapped",
          `Wrapped "${childType.name}" in "${wrapping.map((w) => w.name).join(" > ")}".`,
          path,
        );
      }
    }
    if (!next) {
      const probe = childType.createAndFill();
      const pre = probe ? match.fillBefore(Fragment.from(probe), false) : null;
      if (pre) {
        let m = match;
        pre.forEach((n) => {
          out.push(n.toJSON() as JSONObject);
          m = m.matchType(n.type) ?? m;
        });
        next = m.matchType(childType);
        issue(
          state,
          "info",
          "filled",
          `Inserted required content before "${childType.name}" in "${type.name}".`,
          path,
        );
      }
    }
    if (!next) {
      issue(
        state,
        "warn",
        "invalid-content",
        `"${childType.name}" is not allowed in "${type.name}"; dropped.`,
        path,
      );
      continue;
    }
    match = next;
    out.push(candidate);
  }
  const tail = match.fillBefore(Fragment.empty, true);
  if (tail === null) {
    issue(state, "error", "unfillable", `"${type.name}" could not be made valid; removed.`, path);
    return null;
  }
  tail.forEach((n) => {
    out.push(n.toJSON() as JSONObject);
  });
  return mergeTexts(out);
}

/** Adjacent text runs with identical marks are one run (canonical form; matches ProseMirror's own invariant). */
function mergeTexts(nodes: JSONObject[]): JSONObject[] {
  const out: JSONObject[] = [];
  for (const node of nodes) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev["type"] === "text" &&
      node["type"] === "text" &&
      jsonEqual(prev["marks"] ?? [], node["marks"] ?? [])
    ) {
      out[out.length - 1] = { ...prev, text: `${String(prev["text"])}${String(node["text"])}` };
    } else out.push(node);
  }
  return out;
}

/**
 * Sanitize and repair untrusted document JSON against the schema: unknown nodes/marks/attrs are removed with
 * issues, attributes are validated, invalid content is wrapped/filled/dropped. Never throws.
 */
export function normalizeDoc(input: unknown, ctx: NormalizeContext): NormalizeResult {
  const limits = ctx.limits ?? DEFAULT_LIMITS;
  const state: State = { ctx, limits, issues: [], seenIds: new Set(), blocks: 0, truncated: false };
  const docType = ctx.schema.topNodeType;
  const root = isRecord(input) && input["type"] === "doc" ? input : null;
  if (!root) {
    issue(
      state,
      "error",
      "not-a-document",
      "Content is not a document node; replaced by an empty document.",
      "",
    );
  }
  const rawAttrs = root && isRecord(root["attrs"]) ? root["attrs"] : {};
  const lang =
    typeof rawAttrs["lang"] === "string" && LANG.test(rawAttrs["lang"]) ? rawAttrs["lang"] : null;
  const attrs: JSONObject = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    dir: sanitizeDir(rawAttrs["dir"]) ?? "auto",
    lang,
  };
  // EC-LSS-19: the document's own attributes are reported like a block's when they are dropped or corrected.
  for (const [key, was] of Object.entries(rawAttrs))
    if (key !== "schemaVersion" && was !== null && was !== attrs[key])
      issue(
        state,
        "info",
        key in attrs ? "invalid-attr" : "unknown-attr",
        `Dropped attribute "${key}" of the document.`,
        "",
      );
  const children = root && Array.isArray(root["content"]) ? (root["content"] as unknown[]) : [];
  const normalized = children.flatMap((c, i) =>
    normalizeNode(state, c, `/content/${i}`, docType, 1),
  );
  let content = fitChildren(state, docType, normalized, "");
  if (content === null || content.length === 0) {
    content =
      ((docType.createAndFill()?.toJSON() as JSONObject | undefined)?.["content"] as
        | JSONObject[]
        | undefined) ?? [];
  }
  const json: JSONObject = { type: "doc", attrs, content };
  try {
    ctx.schema.nodeFromJSON(json).check();
  } catch (error) {
    issue(
      state,
      "error",
      "check-failed",
      `Normalized document failed validation: ${String(error)}`,
      "",
    );
    const fallback = docType.createAndFill();
    return {
      json: (fallback?.toJSON() as JSONObject | undefined) ?? { type: "doc" },
      issues: state.issues,
      truncated: state.truncated,
    };
  }
  return { json, issues: state.issues, truncated: state.truncated };
}

/** Sanitize one node's attributes in isolation (no parent context): unknown attrs dropped, values validated. */
export function sanitizeNodeAttrs(
  ctx: NormalizeContext,
  typeName: string,
  attrs: Readonly<Record<string, unknown>>,
): Record<string, unknown> | null {
  const type = ctx.schema.nodes[typeName];
  if (!type) return null;
  const state: State = {
    ctx,
    limits: ctx.limits ?? DEFAULT_LIMITS,
    issues: [],
    seenIds: new Set(),
    blocks: 0,
    truncated: false,
  };
  return cleanAttrs(state, type, attrs, "", ctx.sanitizers.nodes.get(typeName));
}
