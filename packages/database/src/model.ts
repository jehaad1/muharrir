import type { FormulaErrorValue } from "./values.ts";
/** Identifier of a field (column). Opaque to the engine; adapters choose the shape. */
export type FieldId = string;
/** Identifier of a row. */
export type RowId = string;
/** Identifier of a view. */
export type ViewId = string;

/** Color tokens for select options (mapped to the design palette by the UI, never literal colors). */
export type ColorToken =
  | "gray"
  | "brown"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red";

/** One option of a select / multi-select field. */
export interface SelectOption {
  readonly id: string;
  readonly label: string;
  readonly color: ColorToken;
}

/** A file attached to a cell. */
export interface FileRef {
  readonly name: string;
  readonly url: string;
  readonly size?: number;
  readonly mime?: string;
}

/** A date or a date range (ISO 8601: `2026-03-01` or `2026-03-01T09:30:00Z`). */
export interface DateValue {
  readonly start: string;
  readonly end?: string;
}

/** What a cell can hold (JSON-safe; maps 1:1 to a Convex document). */
export type CellValue =
  | string
  | number
  | boolean
  | null
  | readonly string[]
  | DateValue
  | readonly FileRef[];

/** Aggregate functions of summary rows and charts. */
export type AggregateFn =
  | "count"
  | "countEmpty"
  | "countFilled"
  | "sum"
  | "avg"
  | "min"
  | "max"
  | "median"
  | "percentEmpty"
  | "percentFilled"
  | "percentChecked"
  | "earliest"
  | "latest";

/** Field kinds that are computed from the row, not stored in `values`. */
export type MetaFieldType = "createdAt" | "updatedAt" | "createdBy" | "updatedBy";

/** A column. */
export type Field = { readonly id: FieldId; readonly name: string } & (
  | { readonly type: "text" }
  | {
      readonly type: "number";
      readonly format?: "plain" | "currency" | "percent" | "scientific";
      readonly currency?: string;
      readonly precision?: number;
    }
  | { readonly type: "select" | "multiSelect"; readonly options: readonly SelectOption[] }
  | { readonly type: "date"; readonly includeTime?: boolean; readonly range?: boolean }
  | { readonly type: "checkbox" | "url" | "email" | "phone" | "person" | "files" }
  | { readonly type: "rating"; readonly max?: number }
  | {
      readonly type: "formula";
      readonly expression: string;
      readonly resultType: "number" | "text" | "boolean" | "date";
    }
  | {
      /** Links to rows of another database (`target` = its id). The cell holds the linked row ids. */
      readonly type: "relation";
      readonly target: string;
      /** `false` = at most one linked row. */
      readonly multiple?: boolean;
      /**
       * Two-way relation: the id of the paired relation field in the TARGET database. The adapter keeps both sides in
       * step (linking A → B also links B → A) and creates the partner when it does not exist yet.
       */
      readonly reverse?: FieldId;
      /** Name for the partner field when it is created (default: the name of this database). */
      readonly reverseName?: string;
    }
  | {
      /** Summarizes `field` of the rows linked through the `relation` field. Computed, never stored. */
      readonly type: "rollup";
      readonly relation: FieldId;
      readonly field: FieldId;
      readonly fn: AggregateFn;
    }
  | { readonly type: MetaFieldType }
);

/** Field type names. */
export type FieldType = Field["type"];

/** One row. `order` is a fractional index (see `orderBetween`). */
export interface Row {
  readonly id: RowId;
  readonly values: Readonly<Record<FieldId, CellValue>>;
  readonly order: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly createdBy?: string;
  readonly updatedBy?: string;
  /** Host row page (opened through `onOpenRow`). */
  readonly pageId?: string;
}

/** Filter operators (which ones apply depends on the field type; see `operatorsFor`). */
export type FilterOp =
  | "is"
  | "isNot"
  | "contains"
  | "notContains"
  | "startsWith"
  | "endsWith"
  | "isEmpty"
  | "isNotEmpty"
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "before"
  | "after"
  | "onOrBefore"
  | "onOrAfter"
  | "within"
  | "hasAny"
  | "hasAll"
  | "hasNone"
  | "checked"
  | "unchecked";

/** `within` value: the last / next `n` units, relative to now. */
export interface RelativeRange {
  readonly dir: "past" | "next";
  readonly n: number;
  readonly unit: "day" | "week" | "month" | "year";
}

/** One condition. */
export interface FilterCondition {
  readonly kind: "condition";
  readonly field: FieldId;
  readonly op: FilterOp;
  readonly value?: unknown;
}

/** AND / OR group (nestable). */
export interface FilterGroup {
  readonly kind: "group";
  readonly mode: "and" | "or";
  readonly items: readonly (FilterCondition | FilterGroup)[];
}

/** One sort key. */
export interface SortSpec {
  readonly field: FieldId;
  readonly dir: "asc" | "desc";
}

/** Grouping (board columns, table groups). */
export interface GroupSpec {
  readonly field: FieldId;
  readonly hideEmpty?: boolean;
  /** Explicit group order (option ids / values); the rest follow. */
  readonly order?: readonly string[];
}

/** What a view shows and how (per-type config lives in `config`). */
export interface View {
  readonly id: ViewId;
  readonly name: string;
  readonly type: "table" | "board" | "list" | "gallery" | "calendar" | "timeline" | "chart";
  readonly filter?: FilterGroup;
  readonly sort?: readonly SortSpec[];
  readonly group?: GroupSpec;
  readonly visibleFields: readonly FieldId[];
  readonly fieldWidths?: Readonly<Record<FieldId, number>>;
  readonly frozenFields?: number;
  readonly wrapCells?: boolean;
  readonly summary?: Readonly<Record<FieldId, AggregateFn>>;
  /** Per-view-type settings (`dateField`, `coverField`, `x`, `y`, `zoom`, …). */
  readonly config?: Readonly<Record<string, unknown>>;
}

/** What a query asks of the rows. */
export interface RowQuery {
  readonly filter?: FilterGroup;
  readonly sort?: readonly SortSpec[];
  readonly group?: GroupSpec;
  readonly search?: string;
  readonly limit: number;
  /** Opaque paging cursor from a previous page. */
  readonly cursor?: string;
}

/** One group of a grouped result. */
export interface GroupInfo {
  /** Group key (option id / value) or `null` for "no value". */
  readonly key: string | null;
  readonly count: number;
}

/** One page of rows. */
export interface RowPage {
  readonly rows: readonly Row[];
  readonly nextCursor: string | null;
  readonly totalCount: number;
  readonly groups?: readonly GroupInfo[];
  /**
   * Rollup values of the page's rows (`rowId → fieldId → value`). Rollups read OTHER databases, so only the adapter can
   * compute them; formulas are computed by the viewer (they may read these values by name).
   */
  readonly computed?: Readonly<
    Record<RowId, Readonly<Record<FieldId, CellValue | FormulaErrorValue>>>
  >;
}

/** A database: fields + views (rows are fetched through the adapter). */
export interface DatabaseSchema {
  readonly name: string;
  readonly fields: readonly Field[];
  readonly views: readonly View[];
}

/** Schema changes the adapter applies atomically. */
export type SchemaOp =
  | { readonly op: "addField"; readonly field: Field; readonly index?: number }
  | { readonly op: "renameField"; readonly id: FieldId; readonly name: string }
  | { readonly op: "updateField"; readonly field: Field; readonly convert?: "convert" | "clear" }
  | { readonly op: "deleteField"; readonly id: FieldId }
  | { readonly op: "moveField"; readonly id: FieldId; readonly index: number }
  | { readonly op: "rename"; readonly name: string };
