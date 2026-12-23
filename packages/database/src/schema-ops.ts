import { convertCell } from "./convert.ts";
import { renameFieldRef } from "./formula/index.ts";
import type {
  DatabaseSchema,
  Field,
  FieldId,
  FilterCondition,
  FilterGroup,
  Row,
  SchemaOp,
  View,
} from "./model.ts";
import type { ValueContext } from "./values.ts";

const pruneFilter = (group: FilterGroup | undefined, id: FieldId): FilterGroup | undefined => {
  if (!group) return group;
  const items = group.items.flatMap((i): (FilterCondition | FilterGroup)[] => {
    if (i.kind === "condition") return i.field === id ? [] : [i];
    const inner = pruneFilter(i, id);
    return inner && inner.items.length > 0 ? [inner] : [];
  });
  return { ...group, items };
};

const pruneView = (view: View, id: FieldId): View => {
  const { group, filter, sort, summary, fieldWidths, ...rest } = view;
  const next: Record<string, unknown> = {
    ...rest,
    visibleFields: view.visibleFields.filter((f) => f !== id),
  };
  const f = pruneFilter(filter, id);
  if (f) next["filter"] = f;
  if (sort) next["sort"] = sort.filter((s) => s.field !== id);
  if (group && group.field !== id) next["group"] = group;
  if (summary)
    next["summary"] = Object.fromEntries(Object.entries(summary).filter(([k]) => k !== id));
  if (fieldWidths)
    next["fieldWidths"] = Object.fromEntries(Object.entries(fieldWidths).filter(([k]) => k !== id));
  if (view.config)
    next["config"] = Object.fromEntries(Object.entries(view.config).filter(([, v]) => v !== id));
  return next as unknown as View; // as-ok: built from a View minus removed keys
};

/** Result of applying schema operations. */
export interface SchemaResult {
  readonly schema: DatabaseSchema;
  readonly rows: readonly Row[];
}

/**
 * Apply schema operations (pure; adapters call this inside their transaction). Deleting a field also removes its
 * values and every reference to it in views; renaming rewrites formulas that read it; changing a field's type
 * converts or clears values (`convert`, default).
 *
 * @example
 * const { schema, rows } = applySchemaOps(schema, rows, [{ op: "renameField", id: "title", name: "Name" }], ctx);
 * @since 1.0.0
 */
export function applySchemaOps(
  schema: DatabaseSchema,
  rows: readonly Row[],
  ops: readonly SchemaOp[],
  ctx: ValueContext,
): SchemaResult {
  let fields = [...schema.fields];
  let views = [...schema.views];
  let name = schema.name;
  let data = rows;
  for (const op of ops) {
    switch (op.op) {
      case "rename":
        name = op.name;
        break;
      case "addField": {
        if (fields.some((f) => f.id === op.field.id)) break;
        fields.splice(op.index ?? fields.length, 0, op.field);
        views = views.map((v) =>
          v.type === "table" || v.type === "list"
            ? { ...v, visibleFields: [...v.visibleFields, op.field.id] }
            : v,
        );
        break;
      }
      case "renameField": {
        const old = fields.find((f) => f.id === op.id);
        if (!old) break;
        fields = fields.map((f) => (f.id === op.id ? ({ ...f, name: op.name } as Field) : f)); // as-ok: same variant, new name
        fields = fields.map((f) =>
          f.type === "formula"
            ? { ...f, expression: renameFieldRef(f.expression, old.name, op.name) }
            : f,
        );
        break;
      }
      case "updateField": {
        const old = fields.find((f) => f.id === op.field.id);
        if (!old) break;
        // A relation pointing at another database keeps its type but its links stop meaning anything.
        const retargeted =
          old.type === "relation" && op.field.type === "relation" && old.target !== op.field.target;
        if (old.type !== op.field.type || retargeted) {
          const clear = op.convert === "clear";
          data = data.map((r) => {
            const v = r.values[old.id];
            if (v === undefined) return r;
            const nextValue = clear ? null : convertCell(old, op.field, v, ctx);
            const { [old.id]: _drop, ...rest } = r.values;
            return nextValue === null
              ? { ...r, values: rest }
              : { ...r, values: { ...rest, [old.id]: nextValue } };
          });
        }
        // Removing a select option keeps stored ids: cells show a "removed option" chip until cleaned (docs/internals/database.md §7).
        fields = fields.map((f) => (f.id === op.field.id ? op.field : f));
        break;
      }
      case "deleteField": {
        fields = fields.filter((f) => f.id !== op.id);
        views = views.map((v) => pruneView(v, op.id));
        data = data.map((r) => {
          if (!(op.id in r.values)) return r;
          const { [op.id]: _drop, ...rest } = r.values;
          return { ...r, values: rest };
        });
        break;
      }
      case "moveField": {
        const at = fields.findIndex((f) => f.id === op.id);
        const moved = fields[at];
        if (!moved) break;
        fields.splice(at, 1);
        fields.splice(Math.max(0, Math.min(fields.length, op.index)), 0, moved);
        break;
      }
    }
  }
  return { schema: { name, fields, views }, rows: data };
}
