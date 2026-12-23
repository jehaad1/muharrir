import type { View } from "../model.ts";

const key = (v: View): string => JSON.stringify({ ...v, filter: undefined, sort: undefined });
const volatile = (v: View): string => JSON.stringify([v.filter ?? null, v.sort ?? null]);

/** What to do with an edited view. */
export interface ViewEditPlan {
  /** Save this view through the adapter (structural settings, for viewers who may edit views). */
  readonly persist: View | null;
  /** Keep this view as the viewer's private working copy (`null` = identical to the saved one). */
  readonly draft: View | null;
}

/**
 * Decide where a view edit goes (docs/internals/database.md §1). Layout settings (fields, widths, grouping, summaries, config) are saved
 * for viewers who may edit views; filter and sort changes always stay a private draft until "Save to view"; viewers who
 * cannot edit views keep everything private.
 *
 * @example
 * applyViewEdit(saved, working, { ...working, sort: [{ field: "due", dir: "asc" }] }, true) // { persist: null, draft: … }
 * @since 1.0.0
 */
export function applyViewEdit(
  saved: View,
  working: View,
  next: View,
  canEdit: boolean,
): ViewEditPlan {
  if (!canEdit)
    return { persist: null, draft: JSON.stringify(next) === JSON.stringify(saved) ? null : next };
  if (key(next) !== key(working)) {
    const { filter: _f, sort: _s, ...rest } = next;
    const persist: View = {
      ...rest,
      ...(saved.filter ? { filter: saved.filter } : {}),
      ...(saved.sort ? { sort: saved.sort } : {}),
    };
    return { persist, draft: volatile(next) === volatile(persist) ? null : next };
  }
  return { persist: null, draft: volatile(next) === volatile(saved) ? null : next };
}

/** Is the working copy different from the saved view (shows "Save to view / Reset")? */
export const isDirty = (saved: View, working: View, canEdit: boolean): boolean =>
  canEdit
    ? volatile(saved) !== volatile(working)
    : JSON.stringify(saved) !== JSON.stringify(working);
