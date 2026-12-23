import { lintAccessibility } from "../diagnostics/a11y.ts";
import type { CircuitBreaker } from "../diagnostics/circuit-breaker.ts";
import { diagnose } from "../diagnostics/diagnose.ts";
import { explainKey } from "../diagnostics/explain-key.ts";
import { type FlightRecorder, replay } from "../diagnostics/flight-recorder.ts";
import type { MetricsRecorder } from "../diagnostics/metrics.ts";
import { ghostKey } from "../features/ghost/state.ts";
import type { Kernel } from "../kernel/index.ts";
import { indexOf } from "./blocks-ops.ts";
import type { Compiled } from "./compile.ts";
import type { GuardState } from "./mode-guard.ts";
import type { MuharrirEditor } from "./types.ts";

/** Dependencies of the diagnostics surface. */
export interface DiagnosticsDeps {
  readonly kernel: Kernel;
  readonly compiled: Compiled;
  readonly guard: GuardState;
  readonly breaker: CircuitBreaker;
  readonly recorder: FlightRecorder;
  readonly metrics: MetricsRecorder;
  rawContent(): unknown;
  report(error: unknown): void;
}

/** `editor.diagnostics`: invariants, flight recorder/replay, key tracing, metrics. */
export function createDiagnosticsApi(deps: DiagnosticsDeps): MuharrirEditor["diagnostics"] {
  const { kernel, compiled, guard } = deps;
  const contextStack = (): string[] => {
    const $from = kernel.state.selection.$from;
    // A visible inline suggestion is the most specific context: Tab/Esc/Mod-→ belong to it first.
    const out: string[] = ghostKey.getState(kernel.state) ? ["ghost"] : [];
    for (let d = $from.depth; d >= 0; d--) out.push($from.node(d).type.name);
    return out;
  };
  return {
    diagnose: () =>
      diagnose({
        doc: kernel.state.doc,
        limits: compiled.limits,
        features: new Set(compiled.features.keys()),
        openCircuits: deps.breaker.open(),
      }),
    a11y: () => lintAccessibility(kernel.state.doc),
    report: (error) => deps.report(error),
    exportLog: (o) => deps.recorder.export(o),
    replay: (log) => replay(log, kernel.schema),
    explainKey: (event, context) =>
      explainKey(compiled.keymap, event, {
        composing: false,
        overlay: null,
        mode: guard.mode,
        contextStack: contextStack(),
        selection:
          kernel.state.selection.constructor.name === "NodeSelection"
            ? "node"
            : kernel.state.selection.empty
              ? "caret"
              : "range",
        ...context,
      }),
    metrics: () =>
      deps.metrics.snapshot({
        blocks: indexOf(kernel.state.doc).size,
        docSize: kernel.state.doc.content.size,
      }),
    rawContent: deps.rawContent,
  };
}
