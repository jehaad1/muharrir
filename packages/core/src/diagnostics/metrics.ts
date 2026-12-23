/** Counters and timings for host APM (`editor.diagnostics.metrics()`). */
export interface Metrics {
  readonly transactions: number;
  readonly docChanges: number;
  readonly changeEvents: number;
  readonly searches: number;
  readonly errors: number;
  /** Milliseconds the editor spent reacting to the latest transaction (subscribers, recorder, events). */
  readonly lastTransactionMs: number;
  readonly blocks: number;
  readonly docSize: number;
  /** `createEditor()` → `ready`, in ms. */
  readonly readyMs: number | null;
  /** Time `mount()` took (view creation), in ms; `null` until mounted. */
  readonly mountMs: number | null;
  /** Duration of the latest document scan done for a search, in ms. */
  readonly lastSearchMs: number;
  /** Upload lifecycle counters. */
  readonly uploads: {
    readonly queued: number;
    readonly done: number;
    readonly failed: number;
    readonly aborted: number;
  };
  /**
   * A rough estimate of the memory the document model holds (bytes): about 32 bytes per document token plus 512 per
   * block. For trend lines in APM, not for accounting; `performance.memory` is the truth where the browser has it.
   */
  readonly memoryEstimateBytes: number;
}

/** Numeric gauges a recorder can set. */
export type MetricsGauge = "lastTransactionMs" | "readyMs" | "mountMs" | "lastSearchMs";
/** Counters a recorder can increment. */
export type MetricsCounter = "transactions" | "docChanges" | "changeEvents" | "searches" | "errors";

/** Mutable counter set. */
export interface MetricsRecorder {
  inc(name: MetricsCounter): void;
  set(name: MetricsGauge, value: number): void;
  /** Count an upload lifecycle event (`queued`, `done`, `error` → failed, `abort` → aborted; others are ignored). */
  upload(type: string): void;
  /** Add a `performance.mark("muharrir:<name>")` (best effort: absent platforms and old browsers are fine). */
  mark(name: string): void;
  /** Run `fn`, record its duration into `gauge` (when given) and emit `performance.measure("muharrir:<label>")`. */
  time<T>(label: string, fn: () => T, gauge?: MetricsGauge): T;
  snapshot(extra: { blocks: number; docSize: number }): Metrics;
}

/** Create the recorder; marks and measures use the `muharrir:` prefix so APM tools can pick them up. */
export function createMetrics(): MetricsRecorder {
  const counts = { transactions: 0, docChanges: 0, changeEvents: 0, searches: 0, errors: 0 };
  const gauges: Record<MetricsGauge, number | null> = {
    lastTransactionMs: 0,
    readyMs: null,
    mountMs: null,
    lastSearchMs: 0,
  };
  const uploads = { queued: 0, done: 0, failed: 0, aborted: 0 };
  const mark = (name: string): void => {
    try {
      performance.mark?.(`muharrir:${name}`);
    } catch {
      /* marks are best-effort */
    }
  };
  return {
    inc: (name) => {
      counts[name]++;
    },
    set: (name, value) => {
      gauges[name] = value;
    },
    upload: (type) => {
      if (type === "queued") uploads.queued++;
      else if (type === "done") uploads.done++;
      else if (type === "error") uploads.failed++;
      else if (type === "abort") uploads.aborted++;
      else return;
      mark(`upload:${type}`);
    },
    mark,
    time(label, fn, gauge) {
      const t0 = performance.now();
      try {
        return fn();
      } finally {
        const ms = performance.now() - t0;
        if (gauge) gauges[gauge] = ms;
        try {
          performance.measure?.(`muharrir:${label}`, { start: t0, duration: ms });
        } catch {
          /* measure is best-effort */
        }
      }
    },
    snapshot: (extra) => ({
      ...counts,
      lastTransactionMs: gauges.lastTransactionMs ?? 0,
      readyMs: gauges.readyMs,
      mountMs: gauges.mountMs,
      lastSearchMs: gauges.lastSearchMs ?? 0,
      uploads: { ...uploads },
      memoryEstimateBytes: extra.docSize * 32 + extra.blocks * 512,
      ...extra,
    }),
  };
}
