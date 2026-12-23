/** Package version marker (kept in sync by Changesets). */
export {
  computeRollups,
  hasRelations,
  linkedIds,
  mergeComputed,
  type RelationResolver,
  rowTitle,
} from "./relations.ts";
export const VERSION: string = "1.1.0";

export type {
  DatabaseAction,
  DatabaseAdapter,
  DatabaseTemplate,
  RowPosition,
  SchemaState,
} from "./adapter.ts";
export { type AggregateValue, aggregate, aggregatesFor } from "./aggregate.ts";
export {
  type AiCondition,
  type DatabaseAiSource,
  type DatabaseAiSourceOptions,
  databaseAiSource,
} from "./ai-source.ts";
export { type ConversionPreview, convertCell, previewConversion } from "./convert.ts";
export {
  CSV_LIMITS,
  type CsvExportOptions,
  type CsvTable,
  cellsFromStrings,
  detectDelimiter,
  exportCsv,
  guardFormula,
  inferFields,
  parseCsv,
} from "./csv.ts";
export { matchesCondition, matchesFilter, operatorsFor, relativeWindow } from "./filter.ts";
export {
  computeFormulas,
  type FieldRef,
  type FormulaContext,
  type FormulaSyntaxError,
  FUNCTIONS,
  type FunctionDef,
  fieldRefs,
  formulaFunctionList,
  parseFormula,
  renameFieldRef,
  validateFormula,
} from "./formula/index.ts";
export { DATABASE_MESSAGES, type DatabaseMessages, ensureDatabaseMessages } from "./i18n/index.ts";
export { type MemoryDatabaseOptions, memoryDatabaseAdapter } from "./memory-adapter.ts";
export type * from "./model.ts";
export { needsRenumber, orderBetween } from "./order.ts";
export {
  evaluateQuery,
  filterRows,
  groupKeysOf,
  groupRows,
  type RowGroup,
  sortRows,
} from "./query.ts";
export {
  backfillEdits,
  type CellEdit,
  type LinkStore,
  newPartnerField,
  partnerOf,
  type RelationField,
  reverseEdits,
  withCell,
} from "./reverse-links.ts";
export { applySchemaOps, type SchemaResult } from "./schema-ops.ts";
export { type TemplateData, templateData } from "./templates.ts";
export { CellView, type CellViewProps, safeHref } from "./ui/cell-view.tsx";
export type { UserLookup } from "./ui/context.tsx";
export { DatabaseBlocks, type DatabaseBlocksProps } from "./ui/database-blocks.tsx";
export { DatabaseView, type DatabaseViewProps } from "./ui/database-view.tsx";
export {
  createDatabaseHistory,
  type DatabaseHistory,
  HISTORY_LIMIT,
  inversePatch,
} from "./undo.ts";
export {
  type Computed,
  cellOf,
  cellText,
  compareCells,
  dateSpan,
  dateStart,
  dateText,
  type FormulaErrorValue,
  foldText,
  isEmpty,
  isFormulaError,
  numberOptions,
  optionLabel,
  toTime,
  type ValueContext,
} from "./values.ts";
