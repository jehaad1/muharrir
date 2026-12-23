/** Package version marker (kept in sync by Changesets). */
export const VERSION: string = "1.1.0";

export type { ArbitraryDocOptions } from "./arbitrary.ts";
export { arbitraryDoc } from "./arbitrary.ts";
export type { GenerateDocOptions } from "./big-doc.ts";
export { generateDoc, median, percentile, seededRandom } from "./big-doc.ts";
export type { FakeClock } from "./contracts.ts";
export { documentStoreContract, fakeClock, keyValueStoreContract } from "./contracts.ts";
export type { Modifiers } from "./driver.ts";
export { backspace, caretIn, outline, press, selectText, type, where } from "./driver.ts";
export { blocksDoc, docOf, HOSTILE_DOCS, MIXED_SCRIPT_TEXT, para, text } from "./fixtures.ts";
export type { MemoryNestedStore } from "./nested-store.ts";
export { memoryNestedStore, nestedStoreContract } from "./nested-store.ts";
