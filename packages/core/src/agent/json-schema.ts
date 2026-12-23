import type { Compiled } from "../editor/compile.ts";
import type { NodeType, Schema } from "../kernel/index.ts";
import type { OperationName } from "./types.ts";

type JsonSchema = Readonly<Record<string, unknown>>;

/** Node types that may appear (directly) inside `type`, by exploring its content automaton. */
export function allowedChildren(type: NodeType): readonly string[] {
  const out = new Set<string>();
  const seen = new Set<unknown>();
  const visit = (match: NodeType["contentMatch"]): void => {
    if (seen.has(match)) return;
    seen.add(match);
    for (let i = 0; i < match.edgeCount; i++) {
      const edge = match.edge(i);
      out.add(edge.type.name);
      visit(edge.next);
    }
  };
  visit(type.contentMatch);
  return [...out];
}

function nodeSchema(
  type: NodeType,
  schema: Schema,
  descriptions: Readonly<Record<string, string>>,
): JsonSchema {
  const props: Record<string, JsonSchema> = {};
  for (const [name, spec] of Object.entries(type.spec.attrs ?? {})) {
    props[name] = {
      default: spec.default ?? null,
      ...(descriptions[name] ? { description: descriptions[name] } : {}),
    };
  }
  const children = type.isLeaf ? [] : allowedChildren(type);
  const marks =
    type.markSet === null ? Object.keys(schema.marks) : (type.markSet ?? []).map((m) => m.name);
  return {
    type: "object",
    required: ["type"],
    additionalProperties: false,
    properties: {
      type: { const: type.name },
      ...(Object.keys(props).length > 0
        ? { attrs: { type: "object", properties: props, additionalProperties: false } }
        : {}),
      ...(type.name === "text"
        ? {
            text: { type: "string", minLength: 1 },
            marks: { type: "array", items: { $ref: "#/$defs/mark" } },
          }
        : {}),
      ...(children.length > 0
        ? {
            content: {
              type: "array",
              items: { oneOf: children.map((c) => ({ $ref: `#/$defs/node_${c}` })) },
            },
          }
        : {}),
    },
    "x-marks": marks,
  };
}

/** JSON Schema for the document of THIS editor (enabled nodes/marks only), derived from the live schema. */
export function documentJsonSchema(compiled: Compiled): JsonSchema {
  const { schema } = compiled;
  const descriptions = new Map<string, Record<string, string>>();
  for (const f of compiled.features.values())
    for (const n of f.nodes ?? []) descriptions.set(n, { ...(f.agent?.attrs ?? {}) });
  const defs: Record<string, JsonSchema> = {};
  for (const [name, type] of Object.entries(schema.nodes))
    defs[`node_${name}`] = nodeSchema(type, schema, descriptions.get(name) ?? {});
  defs["mark"] = {
    oneOf: Object.entries(schema.marks).map(([name, mark]) => ({
      type: "object",
      required: ["type"],
      properties: {
        type: { const: name },
        ...(Object.keys(mark.spec.attrs ?? {}).length > 0
          ? {
              attrs: {
                type: "object",
                properties: Object.fromEntries(
                  Object.keys(mark.spec.attrs ?? {}).map((k) => [k, {}]),
                ),
              },
            }
          : {}),
      },
    })),
  };
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Muharrir document",
    type: "object",
    required: ["type", "content"],
    properties: {
      type: { const: "doc" },
      attrs: { type: "object" },
      content: {
        type: "array",
        minItems: 1,
        items: {
          oneOf: allowedChildren(schema.topNodeType).map((c) => ({ $ref: `#/$defs/node_${c}` })),
        },
      },
    },
    $defs: defs,
  };
}

const POSITION: JsonSchema = {
  oneOf: ["before", "after", "startOf", "endOf"].map((k) => ({
    type: "object",
    required: [k],
    properties: { [k]: { type: "string" } },
    additionalProperties: false,
  })),
};

/** Tool/operation input schemas (shipped to LLM providers; validated again on apply). */
export function operationSchemas(): Readonly<Record<OperationName, JsonSchema>> {
  const id = { type: "string", pattern: "^[0-9A-Za-z]{12}$" };
  const ids = { type: "array", items: id, minItems: 1 };
  return {
    insert_blocks: {
      type: "object",
      required: ["op", "position"],
      properties: {
        op: { const: "insert_blocks" },
        position: POSITION,
        markdown: { type: "string" },
        blocks: {
          type: "array",
          items: {
            type: "object",
            required: ["type"],
            properties: {
              type: { type: "string" },
              attrs: { type: "object" },
              text: { type: "string" },
            },
          },
        },
      },
    },
    update_block: {
      type: "object",
      required: ["op", "id"],
      properties: {
        op: { const: "update_block" },
        id,
        attrs: { type: "object" },
        text: { type: "string" },
        markdown: { type: "string" },
        baseHash: { type: "string" },
      },
    },
    delete_blocks: {
      type: "object",
      required: ["op", "ids"],
      properties: { op: { const: "delete_blocks" }, ids },
    },
    move_blocks: {
      type: "object",
      required: ["op", "ids", "to"],
      properties: { op: { const: "move_blocks" }, ids, to: POSITION },
    },
    turn_into: {
      type: "object",
      required: ["op", "ids", "type"],
      properties: {
        op: { const: "turn_into" },
        ids,
        type: { type: "string" },
        attrs: { type: "object" },
      },
    },
    sort_blocks: {
      type: "object",
      required: ["op", "parent"],
      properties: {
        op: { const: "sort_blocks" },
        parent: { type: "string" },
        options: { type: "object" },
      },
    },
    replace_text: {
      type: "object",
      required: ["op", "find", "replace"],
      properties: {
        op: { const: "replace_text" },
        find: { type: "string", minLength: 1 },
        replace: { type: "string" },
        scope: id,
        all: { type: "boolean" },
        regex: { type: "boolean" },
        caseSensitive: { type: "boolean" },
      },
    },
  };
}
