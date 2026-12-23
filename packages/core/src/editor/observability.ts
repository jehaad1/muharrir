import type { MetricsRecorder } from "../diagnostics/metrics.ts";
import type { Emitter } from "../events/emitter.ts";
import type { EventMap } from "../events/types.ts";

/**
 * Feed the metrics and the `performance.mark("muharrir:*")` timeline from the editor's own events: `ready` (with the time
 * since `startedAt`), `change`, `upload` lifecycle, `focus`, `destroy`. Search scans report through the search host.
 */
export function observe(
  emitter: Emitter<EventMap>,
  metrics: MetricsRecorder,
  startedAt: number,
): void {
  emitter.on("ready", () => {
    metrics.set("readyMs", performance.now() - startedAt);
    metrics.mark("ready");
  });
  emitter.on("change", () => {
    metrics.inc("changeEvents");
    metrics.mark("change");
  });
  emitter.on("upload", (event) => metrics.upload(event.type));
  emitter.on("modeChange", () => metrics.mark("mode"));
  emitter.on("destroy", () => metrics.mark("destroy"));
}
