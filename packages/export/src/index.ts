/** Package version marker (kept in sync by Changesets). */
export const VERSION: string = "1.1.0";

export { type CsvOptions, csvToTable, parseCsv, tableRows, tableToCsv } from "./csv.ts";
export type { DocxAsset } from "./docx/context.ts";
export { type DocxImport, type DocxImportOptions, fromDocx } from "./docx/read.ts";
export type { DocxImportReport, ImportedAsset } from "./docx/read-model.ts";
export { type DocxExport, type DocxOptions, type DocxReport, toDocx } from "./docx/write.ts";
export { isDateFormat, serialToIso } from "./xlsx/dates.ts";
export {
  columnOf,
  fromXlsx,
  type XlsxImport,
  type XlsxImportOptions,
  type XlsxImportReport,
  type XlsxSheet,
} from "./xlsx/read.ts";
export { columnLetters, tableToXlsx } from "./xlsx/write.ts";
export { DEFAULT_ZIP_LIMITS, readZipAsync, type ZipLimits } from "./zip.ts";
