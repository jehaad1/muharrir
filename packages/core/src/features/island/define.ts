import type { JSONObject } from "../../internal/json.ts";
import { KernelNodeBuilder } from "../../kernel/index.ts";
import {
  type AgentDescriptor,
  type AnyFeature,
  defineFeature,
  type FeatureDefinition,
} from "../../registry/types.ts";
import { islandSearchSupport } from "../../search/islands.ts";
import { islandView, previewText } from "./node-view.ts";
import type { NestedBlockConfig, NestedLazy } from "./registry.ts";

const MAX_DOC_CHARS = 1_000_000;
const PRESET = /^[a-z][a-z0-9-]{0,31}$/;
const BLOCK_ID = /^[a-z][A-Za-z0-9]{0,31}$/;
const DOC_ID = /^[A-Za-z0-9_.:@/-]{1,128}$/;

/** A child document is accepted only as a plain `doc` object of bounded size; the child editor validates it fully. */
export function safeDoc(value: unknown): JSONObject | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const doc = value as { type?: unknown; content?: unknown };
  if (doc.type !== "doc" || !Array.isArray(doc.content)) return null;
  try {
    return JSON.stringify(value).length <= MAX_DOC_CHARS ? (value as JSONObject) : null; // as-ok: checked above
  } catch {
    return null;
  }
}

function parseDoc(raw: string | null): JSONObject | null {
  if (!raw || raw.length > MAX_DOC_CHARS) return null;
  try {
    return safeDoc(JSON.parse(raw));
  } catch {
    return null;
  }
}

const text = (value: unknown, limit: number): string | null =>
  typeof value === "string" && value !== "" ? value.slice(0, limit) : null;

/** What `defineNestedEditorBlock` takes (`docs/internals/nested-editors.md §3`). */
export interface NestedEditorBlockSpec {
  /** Node type name and feature id (`noteCard`, `syncedBlock`): a letter, then letters/digits. */
  readonly id: string;
  /** Where the child document lives: `attr` (inside the node) or `reference` (a store behind `docId`). */
  readonly storage: { readonly kind: "attr" } | { readonly kind: "reference" };
  /** The child editor: its preset (default `comment`) and feature toggles. */
  readonly editor?: {
    readonly preset?: string;
    readonly features?: Readonly<Record<string, boolean>>;
  };
  /** When the child editor mounts (default `visible`; until then the document renders statically). */
  readonly lazy?: NestedLazy;
  /** Nesting limit of this block (default 2, hard max 4). */
  readonly maxDepth?: number;
  /** Reference storage: a missing document shows a placeholder (default) or an empty editor that creates it on first edit. */
  readonly onMissing?: "placeholder" | "empty";
  /** Accessible name of the frame (default: the locale's `island.label`). */
  readonly label?: string;
  /**
   * `isolated` (default): `Ctrl+Z` in the child undoes the child only; the parent's undo never rewinds child typing.
   * `proxy` (attr storage only): child changes are also committed to the parent as **undoable** snapshots (debounced
   * 400 ms, on blur, on `Esc`), so the parent's undo restores the previous child document. Coarse and not
   * collab-friendly; each undo step holds a whole child snapshot (children over ~200 000 characters stay isolated).
   */
  readonly history?: "isolated" | "proxy";
}

/** Build the feature of one nested-editor block (the built-in `island` and every custom block share it). */
export function nestedFeature(spec: NestedEditorBlockSpec): FeatureDefinition<string, object> {
  const { id } = spec;
  const reference = spec.storage.kind === "reference";
  const preset = spec.editor?.preset ?? "comment";
  const feature: AnyFeature = defineFeature<string, object>({
    id,
    group: "structure",
    nodes: [id],
    options: { maxDepth: spec.maxDepth ?? 2 },
    blockAttrs: { types: [id], keys: ["id"] },
    agent: agent(reference),
    fidelity: [
      {
        format: "markdown",
        drops: reference ? ["docId", "title", "preview", "label"] : ["doc", "label"],
      },
    ],
    sanitize: {
      nodes: {
        [id]: (a) => ({
          ...a,
          doc: reference ? null : safeDoc(a["doc"]),
          docId:
            reference && typeof a["docId"] === "string" && DOC_ID.test(a["docId"])
              ? a["docId"]
              : null,
          title: reference ? text(a["title"], 200) : null,
          preview: reference ? text(a["preview"], 500) : null,
          preset:
            typeof a["preset"] === "string" && PRESET.test(a["preset"]) ? a["preset"] : preset,
          label: text(a["label"], 120),
        }),
      },
    },
    extensions(ctx) {
      const config = configOf(spec, feature, ctx.options);
      ctx.islands.declare(config);
      ctx.islands.provideSearch(islandSearchSupport);
      return [nodeOf(spec, config, reference, preset, ctx)];
    },
  });
  return feature;
}

function agent(reference: boolean): AgentDescriptor {
  return {
    description: reference
      ? "An embedded document stored elsewhere and referenced by id."
      : "An embedded editor with its own document (stored in the node).",
    attrs: reference
      ? { docId: "id of the referenced document", title: "cached title", label: "accessible name" }
      : { doc: "child document JSON", preset: "child editor preset", label: "accessible name" },
  };
}

function configOf(
  spec: NestedEditorBlockSpec,
  feature: AnyFeature,
  options: object,
): NestedBlockConfig {
  const asked = (options as { maxDepth?: unknown }).maxDepth;
  const depth = typeof asked === "number" ? asked : (spec.maxDepth ?? 2);
  return {
    block: spec.id,
    storage: spec.storage.kind,
    preset: spec.editor?.preset ?? "comment",
    features: spec.editor?.features ?? {},
    lazy: spec.lazy ?? "visible",
    maxDepth: Math.min(4, Math.max(1, Math.floor(depth))),
    onMissing: spec.onMissing ?? "placeholder",
    history: spec.storage.kind === "attr" && spec.history === "proxy" ? "proxy" : "isolated",
    feature: spec.id === "island" ? null : feature,
  };
}

type Ctx = Parameters<NonNullable<AnyFeature["extensions"]>>[0];

function nodeOf(
  spec: NestedEditorBlockSpec,
  config: NestedBlockConfig,
  reference: boolean,
  preset: string,
  ctx: Ctx,
): ReturnType<typeof KernelNodeBuilder.create> {
  const { id } = spec;
  const custom = id !== "island";
  const attr = (name: string, data: string, fallback: unknown = null) => ({
    default: fallback,
    parseHTML: (el: HTMLElement) => el.getAttribute(data) ?? fallback,
    renderHTML: (a: Record<string, unknown>) => (a[name] ? { [data]: a[name] } : {}),
  });
  return KernelNodeBuilder.create({
    name: id,
    group: "block",
    atom: true,
    selectable: true,
    draggable: true,
    isolating: true,
    addAttributes() {
      return {
        doc: {
          default: null,
          parseHTML: (el: HTMLElement) => parseDoc(el.getAttribute("data-doc")),
          renderHTML: (a: Record<string, unknown>) =>
            a["doc"] ? { "data-doc": JSON.stringify(a["doc"]) } : {},
        },
        docId: attr("docId", "data-doc-id"),
        title: attr("title", "data-title"),
        preview: attr("preview", "data-preview"),
        preset: attr("preset", "data-preset", preset),
        label: attr("label", "aria-label"),
      };
    },
    addNodeView() {
      return ((props: Parameters<typeof islandView>[0]) =>
        islandView(props, ctx.islands, spec.label ?? ctx.t.t("island.label"), config)) as never;
    },
    parseHTML: () =>
      custom
        ? [{ tag: `section[data-nested="${id}"]`, priority: 60 }]
        : [{ tag: "section.muharrir-island:not([data-nested])" }],
    renderHTML: ({ node, HTMLAttributes }) => [
      "section",
      {
        ...HTMLAttributes,
        class: "muharrir-island",
        ...(custom ? { "data-nested": id } : {}),
        role: "group",
        "aria-label": HTMLAttributes["aria-label"] ?? spec.label ?? ctx.t.t("island.label"),
      },
      ["div", { class: "muharrir-island__preview" }, previewOf(node.attrs, reference)],
    ],
    renderMarkdown: (node) => {
      // The whole text, not the short preview: nothing else of the child document is in the file.
      const text = previewOf(
        node.attrs as Record<string, unknown> | undefined, // as-ok: attrs of a JSON node
        reference,
        Number.POSITIVE_INFINITY,
      );
      return text === ""
        ? ""
        : text
            .split("\n")
            .map((l) => `> ${l}`)
            .join("\n");
    },
  });
}

function previewOf(
  attrs: Record<string, unknown> | undefined,
  reference: boolean,
  limit?: number,
): string {
  if (!reference) return previewText(attrs?.["doc"], limit);
  const pick = (v: unknown): string => (typeof v === "string" ? v : "");
  return pick(attrs?.["title"]) || pick(attrs?.["preview"]);
}

/**
 * Declare a custom block that embeds an editor (`docs/internals/nested-editors.md §3`): `storage: { kind: "attr" }` keeps the child document in
 * the node (small, isolated), `{ kind: "reference" }` keeps only a `docId` and loads/saves the document through the
 * `nestedStore` of `<Editor>` (synced blocks, transcluded pages; cycles and missing documents show a placeholder).
 * Pass the result in `extend` and add an insert command or slash item of your own.
 *
 * @example
 * const noteCard = defineNestedEditorBlock({ id: "noteCard", storage: { kind: "attr" }, editor: { preset: "comment" } });
 * <Editor preset="blocks" extend={[noteCard]} />
 * @since 1.0.0
 */
export function defineNestedEditorBlock(spec: NestedEditorBlockSpec): AnyFeature {
  if (!BLOCK_ID.test(spec.id) || spec.id === "island") {
    throw new Error(
      `defineNestedEditorBlock: "${spec.id}" is not a valid block id (a letter, then letters/digits; "island" is taken).`,
    );
  }
  return nestedFeature(spec);
}
