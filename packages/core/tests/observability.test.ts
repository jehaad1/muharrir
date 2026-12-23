// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createMetrics } from "../src/diagnostics/metrics.ts";
import { build, createEditor, type MuharrirEditor } from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
const mk = (options: Parameters<typeof createEditor>[0] = {}): MuharrirEditor => {
  const e = createEditor({ preset: "blocks", ...options });
  open.push(e);
  return e;
};
const marks = (name: string): number =>
  performance.getEntriesByName(`muharrir:${name}`, "mark").length;

describe("EC-OBS-01 · metrics snapshot", () => {
  it("reports load and mount timings, counters and a memory estimate that grows with the document", () => {
    const small = mk({ content: build.doc(build.p(build.text("hi"))) });
    const before = small.diagnostics.metrics();
    expect(before.readyMs).not.toBeNull();
    expect(before.readyMs ?? -1).toBeGreaterThanOrEqual(0);
    expect(before.mountMs).toBeNull();
    const el = document.createElement("div");
    document.body.append(el);
    small.mount(el);
    expect(small.diagnostics.metrics().mountMs ?? -1).toBeGreaterThanOrEqual(0);
    small.selection.set(2);
    small.commands.insertText("more");
    const after = small.diagnostics.metrics();
    expect(after.transactions).toBeGreaterThan(before.transactions);
    expect(after.docChanges).toBeGreaterThanOrEqual(1);
    expect(after.lastTransactionMs).toBeGreaterThanOrEqual(0);
    const big = mk({
      content: build.doc(
        ...Array.from({ length: 200 }, (_, i) => build.p(build.text(`block ${i}`))),
      ),
    });
    expect(big.diagnostics.metrics().memoryEstimateBytes).toBeGreaterThan(
      small.diagnostics.metrics().memoryEstimateBytes * 10,
    );
  });

  it("counts searches with their scan time and upload lifecycle events", () => {
    const e = mk({ content: build.doc(build.p(build.text("alpha beta alpha"))) });
    e.search.setQuery({ text: "alpha" } as never);
    e.search.results();
    const m = e.diagnostics.metrics();
    expect(m.searches).toBeGreaterThanOrEqual(1);
    expect(m.lastSearchMs).toBeGreaterThanOrEqual(0);
    expect(m.uploads).toEqual({ queued: 0, done: 0, failed: 0, aborted: 0 });
  });
});

describe("EC-OBS-01 · upload counters", () => {
  it("count queued / done / failed / aborted and ignore progress events", () => {
    const m = createMetrics();
    for (const t of ["queued", "start", "progress", "done", "queued", "error", "abort"])
      m.upload(t);
    expect(m.snapshot({ blocks: 0, docSize: 0 }).uploads).toEqual({
      queued: 2,
      done: 1,
      failed: 1,
      aborted: 1,
    });
  });
});

describe("EC-OBS-02 · performance marks", () => {
  it("adds muharrir:ready, muharrir:change and muharrir:search marks to the performance timeline", () => {
    const ready = marks("ready");
    const change = marks("change");
    const e = mk({
      content: build.doc(build.p(build.text("x"))),
      change: { idleMs: 0, maxWaitMs: 0 },
    });
    expect(marks("ready")).toBe(ready + 1);
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    e.selection.set(2);
    e.commands.insertText("y");
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        expect(marks("change")).toBeGreaterThan(change);
        e.search.setQuery({ text: "xy" } as never);
        e.search.results();
        expect(marks("search")).toBeGreaterThanOrEqual(1);
        resolve();
      }, 30),
    );
  });
});

describe("EC-OBS-03 · onEvent firehose", () => {
  it("is called for every event with its typed payload, before the handlers; a throwing callback is isolated", () => {
    const seen: string[] = [];
    const e = mk({
      content: build.doc(build.p(build.text("a"))),
      onEvent: (name) => {
        seen.push(String(name));
        if (name === "modeChange") throw new Error("host bug");
      },
    });
    const handled: string[] = [];
    e.on("modeChange", () => handled.push("handler"));
    e.setMode("readOnly");
    expect(seen).toContain("modeChange");
    expect(handled).toEqual(["handler"]); // the handler still ran
    e.setMode("edit");
    expect(seen.filter((n) => n === "modeChange").length).toBe(2);
  });
});
