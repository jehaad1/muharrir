import type { Row } from "../model.ts";
import type { RowGroup } from "../query.ts";

/** What every view receives from `<DatabaseView>`; everything else comes from `useDatabaseUI()`. */
export interface ViewProps {
  readonly rows: readonly Row[];
  /** Present when the view groups (rows listed once per group; multi-select rows appear in each of their groups). */
  readonly groups: readonly RowGroup[] | null;
  readonly total: number;
  readonly hasMore: boolean;
  readonly loadMore: () => void;
  readonly loading: boolean;
}
