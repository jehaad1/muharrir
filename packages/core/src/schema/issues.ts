/** A non-fatal finding from load/validate/normalize/migrate. Never silent (golden rule). */
export interface Issue {
  readonly severity: "info" | "warn" | "error";
  /** Stable code, e.g. `unknown-node`, `invalid-attr`, `stripped-mark`. */
  readonly code: string;
  readonly message: string;
  /** JSON path to the offending node, e.g. `/content/2/content/0`. */
  readonly path: string;
}
