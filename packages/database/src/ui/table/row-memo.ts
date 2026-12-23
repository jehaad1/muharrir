import { useMemo, useRef } from "react";
import type { Row } from "../../model.ts";
import type { ValueContext } from "../../values.ts";

type Handler = (...args: never[]) => void;

/**
 * The same functions for as long as the component lives, each calling the latest version of its handler: a row that is
 * given them has no reason to render again because its table did.
 */
export function useStableHandlers<T extends Readonly<Record<string, Handler>>>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  return useMemo(() => {
    const names = Object.keys(latest.current);
    const stable = names.map((name) => [
      name,
      (...args: never[]) => latest.current[name]?.(...args),
    ]);
    return Object.fromEntries(stable) as T; // as-ok: same keys, same signatures
  }, []);
}

/**
 * Do two contexts show the same text for one row? Loading the next page computes every formula again, which makes a new
 * context although nothing changed for the rows on screen.
 */
export function sameForRow(a: ValueContext, b: ValueContext, rowId: string): boolean {
  if (a === b) return true;
  if (a.locale !== b.locale || a.now !== b.now || a.titleOf !== b.titleOf) return false;
  const [x, y] = [a.computed?.get(rowId), b.computed?.get(rowId)];
  if (x === y) return true;
  if (!x || !y) return false;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => Object.is(x[k], y[k]));
}

/** The data rows among the table's items (group headings are items too), and both ways to look one up in the other. */
export function useDataRows(
  items: readonly ({ readonly kind: "row"; readonly row: Row } | { readonly kind: "group" })[],
): {
  readonly dataRows: readonly Row[];
  /** Item number of each data row. */
  readonly itemIndex: readonly number[];
  /** Data row number of each item that is one. */
  readonly rowIndex: ReadonlyMap<number, number>;
} {
  return useMemo(() => {
    const dataRows: Row[] = [];
    const itemIndex: number[] = [];
    const rowIndex = new Map<number, number>();
    items.forEach((item, i) => {
      if (item.kind !== "row") return;
      rowIndex.set(i, dataRows.length);
      itemIndex.push(i);
      dataRows.push(item.row);
    });
    return { dataRows, itemIndex, rowIndex };
  }, [items]);
}
