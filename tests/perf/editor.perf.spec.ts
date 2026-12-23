import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

/**
 * Browser performance budgets (docs/internals/performance.md §2) against `perf-budget.json#browser`. Run with `npm run perf`
 * (project `perf`). Results are printed as a table and written to `test-results/perf.json`.
 */
const budget = JSON.parse(readFileSync("perf-budget.json", "utf8")).browser;
const results: Record<string, number> = {};
test.describe.configure({ mode: "serial" });

const open = async (page: Page, blocks: number): Promise<void> => {
  await page.goto(`/perf.html?blocks=${blocks}`);
  await page.waitForFunction(() => window.__perf?.paintMs > 0, undefined, { timeout: 120_000 });
};
const heapMb = async (page: Page): Promise<number> => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("Performance.enable");
  const { metrics } = await cdp.send("Performance.getMetrics");
  return (metrics.find((m) => m.name === "JSHeapUsedSize")?.value ?? 0) / 1024 / 1024;
};

for (const blocks of [5000, 20000] as const) {
  test(`${blocks} blocks: ready, keystroke latency, heap and commits stay within budget`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.addInitScript(() => {
      const w = window as unknown as { __ev: number[] };
      w.__ev = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.name === "keydown") w.__ev.push(e.duration);
      }).observe({
        type: "event",
        durationThreshold: 16,
        buffered: true,
      } as PerformanceObserverInit);
    });
    await open(page, blocks);
    const ready = await page.evaluate(() => window.__perf.paintMs);
    // Type 60 characters in the middle of the document.
    await page.locator(".muharrir-prose p").nth(40).click();
    await page.evaluate(() => {
      window.__perf.commits = 0;
    });
    const typed = 60;
    for (let i = 0; i < typed; i++) await page.keyboard.type("a", { delay: 20 });
    await page.waitForTimeout(300);
    const durations = await page.evaluate(() => (window as unknown as { __ev: number[] }).__ev);
    const sorted = [...durations].sort((a, b) => a - b);
    // Event Timing only reports slow events (≥ 16 ms): no entries means every keystroke was faster than that.
    const p95 =
      sorted.length === 0
        ? 0
        : (sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0);
    const commits = await page.evaluate(() => window.__perf.commits);
    const heap = await heapMb(page);
    results[`${blocks}.ready_ms`] = Math.round(ready);
    results[`${blocks}.keydown_p95_ms`] = p95;
    results[`${blocks}.slow_keydowns`] = durations.length;
    results[`${blocks}.heap_mb`] = Math.round(heap);
    results[`${blocks}.commits_per_char`] = Number((commits / typed).toFixed(2));
    console.log(`PERF ${blocks}`, JSON.stringify(results));
    expect(ready).toBeLessThan(budget.ready_ms[String(blocks)]);
    expect(p95).toBeLessThan(budget.keystroke_p95_ms[String(blocks)]);
    expect(heap).toBeLessThan(budget.heap_mb[String(blocks)]);
    expect(commits / typed).toBeLessThan(2.5);
    expect(await page.locator(".muharrir-prose").first().getAttribute("data-large")).toBe(
      blocks > 5000 ? "" : null,
    );
  });
}

test("leak gate: 100 mount/unmount cycles do not grow the heap", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 200);
  await page.evaluate(() => window.__perf.cycle(10)); // warm up
  const before = await heapMb(page);
  await page.evaluate(() => window.__perf.cycle(100));
  const after = await heapMb(page);
  results["leak_delta_mb"] = Number((after - before).toFixed(1));
  console.log("PERF leak", JSON.stringify(results));
  expect(after - before).toBeLessThan(budget.leak_delta_mb_100_cycles);
});
