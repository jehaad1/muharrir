import { MuharrirError } from "../internal/errors.ts";
import { isRecord, type JSONObject } from "../internal/json.ts";
import type { AnyFeature } from "../registry/types.ts";
import type { AttrDefaults } from "../schema/compact-json.ts";
import { isBlobUrl } from "../schema/strip-marks.ts";

/** A portable format. */
export type FormatName = "markdown" | "html" | "text";

/** One thing a lossy export could not carry. */
export interface Loss {
  readonly kind: "node" | "mark";
  readonly type: string;
  /** Attribute names lost (`*` = the construct's formatting is not representable). */
  readonly attrs: readonly string[];
  /** Number of occurrences in the document. */
  readonly count: number;
}

/** Fidelity Report: nothing is lost silently (L2 formats). */
export interface FidelityReport {
  readonly format: FormatName;
  /** `L1` = exact round-trip guaranteed; `L2` = portable, losses listed. */
  readonly level: "L1" | "L2";
  readonly losses: readonly Loss[];
}

/** Error thrown by strict exports when anything would be lost. */
export class FidelityError extends MuharrirError {
  readonly report: FidelityReport;
  constructor(report: FidelityReport) {
    super(
      "E_UNSUPPORTED",
      `Export to ${report.format} would lose data in ${report.losses.length} place(s).`,
      {
        format: report.format,
      },
    );
    this.name = "FidelityError";
    this.report = report;
  }
}

/** Block types that Markdown merges when two of them are adjacent siblings. */
// module-state-ok: immutable lookup table, never mutated
const MERGING_SIBLINGS: ReadonlySet<string> = new Set(["bulletList", "orderedList", "taskList"]);

/**
 * Compute what exporting `doc` to `format` loses, from each feature's declared fidelity notes. `unwritten` names the
 * nodes and marks the format has no syntax for although no feature said so: only their text is in the output.
 */
export function fidelityReport(
  doc: JSONObject,
  format: FormatName,
  features: ReadonlyMap<string, AnyFeature>,
  defaults: AttrDefaults,
  unwritten: (kind: "node" | "mark", type: string) => boolean = () => false,
): FidelityReport {
  const drops = new Map<string, { kind: "node" | "mark"; attrs: readonly string[] }>();
  const addDrops = (kind: "node" | "mark", type: string, attrs: readonly string[]): void => {
    const known = drops.get(`${kind}:${type}`)?.attrs ?? [];
    drops.set(`${kind}:${type}`, { kind, attrs: [...new Set([...known, ...attrs])] });
  };
  for (const def of features.values()) {
    // Block attributes (alignment, colors, indent, direction, line height) ride on every block type that declared
    // them and no Markdown construct can carry them: report them for each type unless the feature said it already.
    if (format === "markdown" && def.blockAttrs) {
      const carried = def.blockAttrs.keys.filter((k) => k !== "id");
      if (def.blockAttrs.keys.includes("id")) carried.push("locked");
      if (def.blockAttrs.keys.includes("lineHeight")) carried.push("lang");
      for (const type of def.blockAttrs.types) addDrops("node", type, carried);
    }
    for (const note of def.fidelity ?? []) {
      if (note.format !== format) continue;
      for (const n of def.nodes ?? []) addDrops("node", n, note.drops);
      for (const m of def.marks ?? []) addDrops("mark", m, note.drops);
    }
  }
  const tally = new Map<
    string,
    { kind: "node" | "mark"; type: string; attrs: Set<string>; count: number }
  >();
  const hit = (kind: "node" | "mark", type: string, lost: readonly string[]): void => {
    if (lost.length === 0) return;
    const key = `${kind}:${type}`;
    const entry = tally.get(key) ?? { kind, type, attrs: new Set<string>(), count: 0 };
    for (const a of lost) entry.attrs.add(a);
    entry.count++;
    tally.set(key, entry);
  };
  const lostAttrs = (kind: "node" | "mark", type: string, attrs: unknown): string[] => {
    if (unwritten(kind, type)) return ["*"];
    const rule = drops.get(`${kind}:${type}`);
    if (!rule) return [];
    if (rule.attrs.includes("*")) return kind === "mark" || isRecord(attrs) ? ["*"] : [];
    const def = (kind === "node" ? defaults.nodes : defaults.marks).get(type) ?? {};
    const present = isRecord(attrs) ? attrs : {};
    return rule.attrs.filter(
      (a) => present[a] !== undefined && present[a] !== null && present[a] !== def[a],
    );
  };
  /** A file that is not uploaded yet has no address to export: Markdown omits it, HTML keeps an empty frame (EC-LSS-14). */
  const unfinished = (attrs: unknown): string[] =>
    isRecord(attrs) && (isBlobUrl(attrs["src"]) || (!attrs["src"] && attrs["uploadId"]))
      ? [format === "markdown" ? "*" : "src"]
      : [];
  const walk = (node: JSONObject): void => {
    const type = String(node["type"]);
    if (type !== "text" && type !== "doc")
      hit("node", type, [...lostAttrs("node", type, node["attrs"]), ...unfinished(node["attrs"])]);
    if (Array.isArray(node["marks"])) {
      for (const mark of node["marks"] as JSONObject[])
        hit("mark", String(mark["type"]), lostAttrs("mark", String(mark["type"]), mark["attrs"]));
    }
    if (Array.isArray(node["content"])) {
      const children = node["content"] as JSONObject[];
      // Markdown has no way to say "these are two lists": adjacent lists of the same kind read back as one.
      if (format === "markdown") {
        for (let i = 1; i < children.length; i++) {
          const a = String(children[i - 1]?.["type"]);
          if (MERGING_SIBLINGS.has(a) && a === String(children[i]?.["type"]))
            hit("node", a, ["adjacent-lists"]);
        }
      }
      for (const child of children) walk(child);
    }
  };
  walk(doc);
  return {
    format,
    level: "L2",
    losses: [...tally.values()].map((e) => ({
      kind: e.kind,
      type: e.type,
      attrs: [...e.attrs],
      count: e.count,
    })),
  };
}
