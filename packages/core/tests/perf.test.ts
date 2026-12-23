// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateDoc, median } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { createEditor, type MuharrirEditor } from "../src/index.ts";
import { ProseNode } from "../src/kernel/index.ts";

/** Headless performance budgets (docs/internals/performance.md §2). Budgets are generous for shared CI runners; see perf-budget.json. */
const budget = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../perf-budget.json"), "utf8"),
).headless;

const time = <T>(f: () => T): [T, number] => {
  const t = performance.now();
  const r = f();
  return [r, performance.now() - t];
};

const SIZES = [5_000, 20_000, 50_000] as const;

describe("perf budgets (headless)", () => {
  for (const n of SIZES) {
    it(`${n} blocks: ready, ids, keystroke, serialize, find stay within budget`, () => {
      const doc = generateDoc({ blocks: n, mix: "rich" });
      const [e, ready] = time(() => createEditor({ preset: "blocks", content: doc }));
      const times: number[] = [];
      e.selection.set(e.tiptap.state.doc.content.size >> 1);
      for (let i = 0; i < 30; i++) times.push(time(() => e.commands.insertText("a"))[1]);
      const [, html] = time(() => e.getHTML());
      const [found, find] = time(() => e.search.setQuery({ term: "muharrir" }));
      expect(found.matches.length).toBeGreaterThan(n / 20);
      console.log(
        `PERF ${n}: ready=${ready.toFixed(0)}ms keystroke(median)=${median(times).toFixed(2)}ms html=${html.toFixed(0)}ms find=${find.toFixed(0)}ms`,
      );
      expect(ready).toBeLessThan(budget.ready_ms[n]);
      expect(median(times)).toBeLessThan(budget.keystroke_median_ms[n]);
      expect(html).toBeLessThan(budget.serialize_html_ms[n]);
      expect(find).toBeLessThan(budget.find_first_ms[n]);
      e.destroy();
    }, 120_000);
  }

  it("EC-MEM transaction cost: a keystroke never traverses the whole document", () => {
    const e = createEditor({
      preset: "blocks",
      content: generateDoc({ blocks: 20_000, mix: "rich" }),
    });
    e.selection.set(e.tiptap.state.doc.content.size >> 1);
    const wide: string[] = [];
    const patched: [string, (...a: never[]) => unknown][] = [];
    for (const name of ["descendants", "nodesBetween"] as const) {
      const proto = ProseNode.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
      const orig = proto[name] as (...a: unknown[]) => unknown;
      patched.push([name, orig as never]);
      proto[name] = function (this: ProseNode, ...args: unknown[]) {
        const to = args[1] as number | undefined;
        if (
          this.type.name === "doc" &&
          (name === "descendants" || (to ?? 0) - Number(args[0]) > this.content.size / 2)
        )
          wide.push(name);
        return orig.apply(this, args);
      };
    }
    try {
      for (let i = 0; i < 10; i++) e.commands.insertText("a");
    } finally {
      for (const [name, orig] of patched)
        (ProseNode.prototype as unknown as Record<string, unknown>)[name] = orig;
    }
    expect(wide).toEqual([]);
    e.destroy();
  }, 60_000);

  it("block id pass: 20k blocks without ids get unique ids within budget", () => {
    const doc = generateDoc({ blocks: 20_000, mix: "plain" });
    const [e, ms] = time(() => createEditor({ preset: "blocks", content: doc }));
    const ids = new Set<unknown>();
    e.tiptap.state.doc.forEach((n) => {
      ids.add(n.attrs["id"]);
    });
    expect(ids.size).toBe(20_000);
    expect(ms).toBeLessThan(budget.id_pass_ms["20000"]);
    e.destroy();
  }, 60_000);

  it("replace-all of 10k matches is one undo step within budget", () => {
    const e = createEditor({
      preset: "blocks",
      content: generateDoc({ blocks: 10_000, mix: "plain", seed: 7 }),
    });
    e.search.setQuery({ term: "muharrir" });
    e.search.setReplacement({ text: "MUHARRIR" } as never);
    const [report, ms] = time(() => e.search.replaceAll());
    expect(report.replaced).toBeGreaterThan(3_000);
    console.log(`PERF replace-all ${JSON.stringify(report).slice(0, 80)} in ${ms.toFixed(0)}ms`);
    expect(ms).toBeLessThan(budget.replace_all_10k_ms);
    e.commands.undo();
    expect(e.getText()).not.toContain("MUHARRIR");
    e.destroy();
  }, 60_000);

  it("instance creation: inline / chat / blocks presets are cheap", () => {
    for (const preset of ["inline", "chat", "blocks"] as const) {
      const samples: number[] = [];
      for (let i = 0; i < 30; i++) {
        const [e, ms] = time(() => createEditor({ preset }));
        samples.push(ms);
        e.destroy();
      }
      console.log(`PERF create ${preset}: ${median(samples).toFixed(1)}ms`);
      expect(median(samples)).toBeLessThan(budget.create_ms[preset]);
    }
  }, 60_000);

  it("EC-PST-15 pasting ~1 MB of HTML stays within budget and is one undo step", () => {
    const e: MuharrirEditor = createEditor({
      preset: "blocks",
      content: { type: "doc", content: [{ type: "paragraph" }] },
    });
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    const html =
      "<p>Some <b>bold</b> and <a href='https://example.com'>linked</a> text for the paste benchmark.</p>".repeat(
        12_000,
      );
    expect(html.length).toBeGreaterThan(1_000_000);
    const [, ms] = time(() => e.clipboard.paste({ html }));
    console.log(`PERF paste ${(html.length / 1e6).toFixed(1)}MB html: ${ms.toFixed(0)}ms`);
    expect(ms).toBeLessThan(budget.paste_1mb_html_ms);
    e.commands.undo();
    expect(e.getText()).toBe("");
    e.destroy();
    el.remove();
  }, 60_000);
});
