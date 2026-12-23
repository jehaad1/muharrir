import type { Compiled } from "../editor/compile.ts";
import { CURRENT_SCHEMA_VERSION } from "../schema/constants.ts";
import type { EditorManifest, OperationName } from "./types.ts";

/** Operation names every editor supports. */
export const OPERATIONS: readonly OperationName[] = [
  "insert_blocks",
  "update_block",
  "delete_blocks",
  "move_blocks",
  "turn_into",
  "sort_blocks",
  "replace_text",
];

/** Describe the enabled features, nodes, marks, attributes, shortcuts and operations of an editor. */
export function buildManifest(compiled: Compiled, preset: string | null = null): EditorManifest {
  const attrDefaults = (
    specs: Readonly<Record<string, { spec: { attrs?: Record<string, { default?: unknown }> } }>>,
  ) =>
    Object.entries(specs).map(([name, type]) => ({
      name,
      attrs: Object.fromEntries(
        Object.entries(type.spec.attrs ?? {}).map(([k, v]) => [k, v.default ?? null]),
      ),
    }));
  return {
    name: "muharrir",
    schemaVersion: CURRENT_SCHEMA_VERSION,
    preset,
    features: [...compiled.features.values()]
      .filter((f) => f.group !== "system" || f.agent !== undefined)
      .map((f) => ({
        id: f.id,
        group: f.group,
        description: f.agent?.description ?? null,
        nodes: f.nodes ?? [],
        marks: f.marks ?? [],
        attrs: f.agent?.attrs ?? {},
        shortcuts: Object.values(f.keymap ?? {}).flatMap((k) => k.keys),
      })),
    nodes: attrDefaults(compiled.schema.nodes).map((n) => {
      const type = compiled.schema.nodes[n.name];
      return {
        name: n.name,
        group: type?.spec.group ?? null,
        content: type?.spec.content ?? null,
        attrs: n.attrs,
      };
    }),
    marks: attrDefaults(compiled.schema.marks),
    operations: OPERATIONS,
    limits: { maxBlocks: compiled.limits.maxBlocks, maxDepth: compiled.limits.maxDepth },
  };
}

/** Render the manifest as a compact system-prompt fragment for LLMs. */
export function manifestToPrompt(manifest: EditorManifest): string {
  const lines: string[] = [
    `The document model has schema version ${manifest.schemaVersion}.`,
    "Blocks and marks you may use:",
  ];
  for (const f of manifest.features) {
    const parts = [...f.nodes.map((n) => `block \`${n}\``), ...f.marks.map((m) => `mark \`${m}\``)];
    if (parts.length === 0) continue;
    const attrs = Object.entries(f.attrs).map(([k, v]) => `${k}: ${v}`);
    lines.push(
      `- ${parts.join(", ")}${f.description ? `: ${f.description}` : ""}${attrs.length ? ` (attrs: ${attrs.join("; ")})` : ""}`,
    );
  }
  lines.push(
    `Operations: ${manifest.operations.join(", ")}. Every block has a stable \`id\`; address blocks by id, never by position.`,
  );
  return lines.join("\n");
}
