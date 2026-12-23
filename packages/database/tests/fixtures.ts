import { type Field, type Row, templateData, type ValueContext } from "../src/index.ts";

export const NOW = Date.parse("2026-03-10T12:00:00Z");
export const CTX: ValueContext = { locale: "en", now: NOW };

export const makeIds = (): (() => string) => {
  let n = 0;
  return () => `r${++n}`;
};

/** Rows with explicit values (order = position). */
export function rows(values: readonly Record<string, Row["values"][string]>[]): readonly Row[] {
  return values.map((v, i) => ({
    id: `r${i + 1}`,
    values: v,
    order: (i + 1) * 1024,
    createdAt: NOW,
    updatedAt: NOW,
  }));
}

export const FIELDS: readonly Field[] = [
  { id: "name", name: "Name", type: "text" },
  { id: "n", name: "Qty", type: "number" },
  {
    id: "s",
    name: "Status",
    type: "select",
    options: [
      { id: "a", label: "Alpha", color: "gray" },
      { id: "b", label: "Beta", color: "blue" },
    ],
  },
  {
    id: "m",
    name: "Tags",
    type: "multiSelect",
    options: [
      { id: "x", label: "X", color: "red" },
      { id: "y", label: "Y", color: "green" },
    ],
  },
  { id: "d", name: "Due", type: "date" },
  { id: "c", name: "Done", type: "checkbox" },
];

export const tasks = (): ReturnType<typeof templateData> =>
  templateData("tasks", { now: NOW, ids: makeIds() });
