import { type Compiled, compile, type SchemaOptions } from "../editor/compile.ts";
import { mentionFromLink } from "../features/inline/markdown.ts";
import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { createMarkdownCodec, type MarkdownCodec, type ProseNode } from "../kernel/index.ts";
import { canonicalize, compactJSON } from "../schema/compact-json.ts";
import type { Issue } from "../schema/issues.ts";
import { type AllowNewer, MIGRATIONS, migrateDoc } from "../schema/migrate.ts";
import { type NormalizeResult, normalizeDoc, sanitizeNodeAttrs } from "../schema/normalize.ts";
import { renderable } from "../schema/renderable.ts";
import { withoutBlobUrls, withoutMarks } from "../schema/strip-marks.ts";
import { docHash } from "../versions/diff.ts";
import { FidelityError, type FidelityReport, type FormatName, fidelityReport } from "./fidelity.ts";
import { htmlToJSON } from "./from-html.ts";
import { exportHtmlLossless, importHtmlLossless } from "./lossless/html-lossless.ts";
import { splitSidecar, writeSidecar } from "./lossless/markdown-sidecar.ts";
import type { LossyKeys, ReconcileReport } from "./lossless/reconcile.ts";
import { CODE_EDGE_SPACE, protectCodeEdgeSpaces } from "./markdown-code.ts";
import { docToText, textToJSON } from "./text.ts";
import { docToHTML } from "./to-html.ts";

/** Supported import formats. */
export type ContentType = "json" | "html" | "markdown" | "text" | "blocknote";

/** Result of loading untrusted content. */
export interface LoadResult {
  readonly json: JSONObject;
  readonly issues: readonly Issue[];
  /** `newer` ⇒ written by a newer schema: open read-only (or refuse); `failed` ⇒ a migration threw: read-only, original kept. */
  readonly status: "current" | "migrated" | "newer" | "failed";
  /** Markdown with a sidecar: how it was used (`exact` restore, `reconciled` after external edits, `unusable`). */
  readonly sidecar?: {
    readonly mode: "exact" | "reconciled" | "unusable";
    readonly report?: ReconcileReport;
  };
}

/** An export plus its Fidelity Report. */
export interface Exported {
  readonly output: string;
  readonly report: FidelityReport;
}

/** JSON text → value (objects pass through); invalid text is an `E_SCHEMA` error, not an exception of another kind. */
function parseJsonText(content: unknown): unknown {
  if (typeof content !== "string") return content;
  try {
    return JSON.parse(content);
  } catch (error) {
    throw new MuharrirError("E_SCHEMA", "Content is not valid JSON.", undefined, { cause: error });
  }
}

/** Headless content pipeline: load/normalize/convert without any editor or DOM (HTML import needs a DOM). */
export interface ContentEngine {
  readonly compiled: Compiled;
  load(
    content: string | JSONObject | readonly unknown[],
    type?: ContentType,
    options?: { allowNewer?: AllowNewer },
  ): LoadResult;
  normalize(json: unknown): NormalizeResult;
  /** Sanitize a single node's attributes (used by attribute-level edits). */
  sanitizeAttrs(
    type: string,
    attrs: Readonly<Record<string, unknown>>,
  ): Record<string, unknown> | null;
  compact(json: JSONObject): JSONObject;
  canonical(json: JSONObject): JSONObject;
  node(json: JSONObject): ProseNode;
  /** HTML of the document. JSON that was never loaded is checked first: no address runs code, unknown nodes keep their text. */
  toHTML(json: JSONObject): string;
  /** `sidecar: true` appends the canonical JSON so the Markdown re-imports exactly (and survives external edits). */
  toMarkdown(json: JSONObject, options?: { strict?: boolean; sidecar?: boolean }): Exported;
  toText(json: JSONObject): string;
  /** Self-contained HTML that re-imports exactly (visible markup + bound canonical JSON payload). */
  toHTMLLossless(json: JSONObject): string;
  /** Import lossless HTML: exact restore when untouched, otherwise a normal HTML parse (`exact: false`). */
  fromHTMLLossless(html: string): LoadResult & { readonly exact: boolean };
  /** Content hash of the canonical form: identical for compact and full JSON of the same document. */
  hash(json: JSONObject): string;
  /** Fidelity Report for a portable format without producing the output. */
  report(json: JSONObject, format: FormatName): FidelityReport;
}

// module-state-ok: immutable list of block attributes Markdown never carries
const COMMON_LOSSY: readonly string[] = [
  "id",
  "dir",
  "textAlign",
  "textColor",
  "backgroundColor",
  "indent",
  "lineHeight",
  "lang",
];

/** Per node type: the attributes the portable Markdown cannot carry (from the features' fidelity notes). */
function lossyKeysOf(compiled: Compiled, renders: (type: string) => boolean): LossyKeys {
  const byType = new Map<string, Set<string>>();
  for (const def of compiled.features.values())
    for (const node of [...(def.nodes ?? []), ...(def.marks ?? [])]) {
      const set = byType.get(node) ?? new Set(COMMON_LOSSY);
      for (const note of def.fidelity ?? [])
        if (note.format === "markdown") for (const k of note.drops) set.add(k);
      if (!renders(node)) set.add("*");
      byType.set(node, set);
    }
  const fallback = new Set(COMMON_LOSSY);
  return (type) => byType.get(type) ?? fallback;
}

/** Create a content engine from schema options (preset, features, extend). */
export function createContentEngine(options: SchemaOptions = {}): ContentEngine {
  const compiled = compile(options);
  let codec: MarkdownCodec | null = null;
  const markdown = (): MarkdownCodec =>
    (codec ??= createMarkdownCodec(
      compiled.extensions,
      (type) => compiled.schema.nodes[type]?.isBlock,
      compiled.schema.nodes["mention"] ? mentionFromLink : undefined,
      (n) => {
        const own = compiled.schema.nodes[n.type ?? ""]?.spec["muharrirText"];
        return typeof own === "function" ? String(own(node(n as JSONObject))) : ""; // as-ok: JSON of a document node
      },
    ));
  const rules = {
    schema: compiled.schema,
    sanitizers: compiled.sanitizers,
    limits: compiled.limits,
  };
  const normalize = (json: unknown): NormalizeResult =>
    normalizeDoc(json, { ...rules, newId: compiled.newId });
  const node = (json: JSONObject): ProseNode => compiled.schema.nodeFromJSON(json);
  const canonicalJson = (json: JSONObject): JSONObject => canonicalize(json, compiled.defaults);
  const plain = (json: JSONObject): JSONObject =>
    withoutBlobUrls(
      compiled.features.has("comment") ? (withoutMarks(json, "comment") as JSONObject) : json, // as-ok: JSON in, JSON out
    );

  // The host may render a document it never loaded (a request body, a row of its database): checked here, at the sink.
  const html = (json: JSONObject): string => docToHTML(node(renderable(plain(json), rules)));

  /** Markdown import with sidecar handling (`docs/internals/fidelity.md`): exact when untouched, reconciled after external edits. */
  const loadMarkdownText = (
    text: string,
    issues: Issue[],
  ): { raw: unknown; sidecar?: LoadResult["sidecar"] } => {
    const split = splitSidecar(text);
    if (!split.sidecar) return { raw: markdown().parse(text) };
    const note = (severity: Issue["severity"], code: string, message: string): void => {
      issues.push({ severity, code, message, path: "" });
    };
    const { json, intact, problem } = split.sidecar;
    if (!json) {
      note(
        "warn",
        "sidecar-unusable",
        `The Muharrir sidecar was ignored (${problem ?? "unreadable"}); imported as portable Markdown.`,
      );
      return { raw: markdown().parse(split.body), sidecar: { mode: "unusable" } };
    }
    // Re-validated like any other untrusted JSON (schema, URL policy, limits) by the normalizer that follows.
    if (intact) return { raw: json, sidecar: { mode: "exact" } };
    const reconcile = options.importers?.reconcile;
    if (!reconcile) {
      note(
        "warn",
        "sidecar-reconcile-unavailable",
        "Markdown was edited outside Muharrir and this editor has no reconciler (`importers: { reconcile: reconcileDocs }`); imported as portable Markdown, the sidecar's exact blocks were not re-attached.",
      );
      return { raw: markdown().parse(split.body), sidecar: { mode: "unusable" } };
    }
    const merged = reconcile(
      json,
      markdown().parse(split.body) as JSONObject,
      lossyKeysOf(compiled, markdown().renders),
    ); // as-ok: parse returns JSON
    const r = merged.report;
    note(
      "info",
      "sidecar-reconciled",
      `Markdown was edited outside Muharrir: ${r.restored} blocks restored exactly, ${r.reattached} re-attached, ${r.added} new, ${r.removed} removed, ${r.ambiguous} ambiguous.`,
    );
    if (r.orphaned.length > 0)
      note(
        "warn",
        "comments-orphaned",
        `The commented text is gone for: ${r.orphaned.join(", ")}.`,
      );
    return { raw: merged.json, sidecar: { mode: "reconciled", report: r } };
  };

  /** EC-LOD-08: legacy BlockNote JSON is only ever imported on request (`contentType: "blocknote"`), never guessed. */
  const loadBlockNote = (parsed: unknown, issues: Issue[]): unknown => {
    const importer = options.importers?.blocknote;
    if (!importer)
      throw new MuharrirError(
        "E_UNSUPPORTED",
        "No BlockNote importer is installed for this editor.",
        {
          hint: "Pass `importers: { blocknote: importBlockNote }` (exported by `@muharrir/core`; no entry installs it by default).",
        },
      );
    const imported = importer(parsed);
    issues.push(...imported.issues);
    return imported.json;
  };

  /** Muharrir JSON: migrate (a failing or too-new migration is reported, EC-LOD-09) before the normalizer sees it. */
  const loadJson = (
    parsed: unknown,
    allowNewer: AllowNewer | undefined,
    issues: Issue[],
  ): { raw: unknown; status: LoadResult["status"] } => {
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return { raw: parsed, status: "current" };
    const migrated = migrateDoc(parsed as JSONObject, {
      ...(allowNewer ? { allowNewer } : {}),
      ...(options.migrations ? { migrations: { ...MIGRATIONS, ...options.migrations } } : {}),
    });
    issues.push(...migrated.issues);
    return { raw: migrated.json, status: migrated.status };
  };

  const engine: ContentEngine = {
    compiled,
    normalize,
    sanitizeAttrs: (type, attrs) => sanitizeNodeAttrs(rules, type, attrs),
    compact: (json) => compactJSON(json, compiled.defaults),
    canonical: (json) => canonicalize(json, compiled.defaults),
    hash: (json) => docHash(canonicalJson(json)),
    node,
    load(source, type = "json", loadOptions = {}) {
      const issues: Issue[] = [];
      // EC-LOD-06: a text input over the size limit fails closed; a byte-order mark is an encoding artifact, not content.
      if (typeof source === "string" && source.length > compiled.limits.maxJsonBytes)
        throw new MuharrirError(
          "E_LIMIT",
          `Content exceeds the ${compiled.limits.maxJsonBytes} character limit.`,
          {
            hint: "Raise `limits.maxJsonBytes` or split the document.",
          },
        );
      const content =
        typeof source === "string" && source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
      let raw: unknown;
      let status: LoadResult["status"] = "current";
      let sidecar: LoadResult["sidecar"];
      if (type === "blocknote") raw = loadBlockNote(parseJsonText(content), issues);
      else if (type === "json") {
        const loaded = loadJson(parseJsonText(content), loadOptions.allowNewer, issues);
        raw = loaded.raw;
        status = loaded.status;
      } else if (typeof content !== "string") {
        throw new MuharrirError(
          "E_INVALID_ARGUMENT",
          `Content of type "${type}" must be a string.`,
        );
      } else if (type === "html") raw = htmlToJSON(content, compiled.schema, compiled.env.document);
      else if (type === "markdown") {
        const md = loadMarkdownText(content, issues);
        raw = md.raw;
        sidecar = md.sidecar;
      } else raw = textToJSON(content, compiled.schema);
      if (status === "newer" || status === "failed") {
        // Newer / unmigratable documents are not rewritten: preserve the JSON as-is for read-only display.
        const result = normalize(raw);
        return { json: result.json, issues: [...issues, ...result.issues], status };
      }
      const result = normalize(raw);
      return {
        json: result.json,
        issues: [...issues, ...result.issues],
        status,
        ...(sidecar ? { sidecar } : {}),
      };
    },
    // Exports never carry comment anchors (docs/internals/collaboration.md §6.2); the canonical JSON and the sidecar still do.
    toHTML: html,
    toMarkdown(json, exportOptions = {}) {
      const codec = markdown();
      const body = codec
        .serialize(protectCodeEdgeSpaces(withoutBlobUrls(json)))
        .replaceAll(CODE_EDGE_SPACE, " ");
      const report = fidelityReport(
        json,
        "markdown",
        compiled.features,
        compiled.defaults,
        (kind, type) => (kind === "node" ? codec.plain.has(type) : !codec.renders(type)),
      );
      if (exportOptions.strict && report.losses.length > 0) throw new FidelityError(report);
      return {
        output: exportOptions.sidecar ? writeSidecar(body, canonicalJson(json)) : body,
        report,
      };
    },
    toText: (json) => docToText(node(renderable(json, rules))),
    toHTMLLossless: (json) => exportHtmlLossless(json, html(json)),
    fromHTMLLossless(html) {
      const parsed = importHtmlLossless(html);
      if (parsed.exact && parsed.json) return { ...engine.load(parsed.json, "json"), exact: true };
      return { ...engine.load(parsed.body, "html"), exact: false };
    },
    // What Markdown writes as plain text is known once it is written.
    report: (json, format) =>
      format === "markdown"
        ? engine.toMarkdown(json).report
        : fidelityReport(json, format, compiled.features, compiled.defaults),
  };
  return engine;
}
