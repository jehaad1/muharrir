import { describe, expect, it } from "vitest";
import { createLiveBudget, type LiveIsland } from "../src/islands/live-budget.ts";

function island(busy = false): LiveIsland & { evicted: number } {
  const state = { evicted: 0 };
  return Object.assign(state, {
    busy: () => busy,
    evict: async () => {
      state.evicted++;
    },
  });
}
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("EC-NST-15 · live nested editors are capped", () => {
  it("evicts the least recently used idle island once over the budget", async () => {
    const budget = createLiveBudget(2);
    const [a, b, c] = [island(), island(), island()];
    budget.register("a", a as LiveIsland);
    budget.register("b", b as LiveIsland);
    budget.register("c", c as LiveIsland);
    await settle();
    expect([a.evicted, b.evicted, c.evicted]).toEqual([1, 0, 0]);
  });

  it("touch makes an island the most recent", async () => {
    const budget = createLiveBudget(2);
    const [a, b, c] = [island(), island(), island()];
    budget.register("a", a as LiveIsland);
    budget.register("b", b as LiveIsland);
    budget.touch("a");
    budget.register("c", c as LiveIsland);
    await settle();
    expect([a.evicted, b.evicted, c.evicted]).toEqual([0, 1, 0]);
  });

  it("never evicts a busy island (focused, unsaved or on screen) even over budget", async () => {
    const budget = createLiveBudget(1);
    const [a, b] = [island(true), island(true)];
    budget.register("a", a as LiveIsland);
    budget.register("b", b as LiveIsland);
    await settle();
    expect([a.evicted, b.evicted]).toEqual([0, 0]);
    expect(budget.size()).toBe(2);
  });

  it("skips busy ones and takes the next idle island", async () => {
    const budget = createLiveBudget(1);
    const [a, b] = [island(true), island()];
    budget.register("a", a as LiveIsland);
    budget.register("b", b as LiveIsland);
    budget.register("c", island() as LiveIsland);
    await settle();
    expect(a.evicted).toBe(0);
    expect(b.evicted).toBe(1);
  });

  it("a failed flush leaves the island live and does not throw", async () => {
    const budget = createLiveBudget(1);
    const failing: LiveIsland = { busy: () => false, evict: () => Promise.reject(new Error("x")) };
    budget.register("a", failing);
    budget.register("b", island() as LiveIsland);
    await settle();
    expect(budget.size()).toBe(2);
  });

  it("does not evict the same island twice while it is being flushed", async () => {
    const budget = createLiveBudget(1);
    let calls = 0;
    const slow: LiveIsland = {
      busy: () => false,
      evict: () => {
        calls++;
        return new Promise((r) => setTimeout(r, 10));
      },
    };
    budget.register("a", slow);
    budget.register("b", island() as LiveIsland);
    budget.register("c", island() as LiveIsland);
    await settle();
    expect(calls).toBe(1);
  });

  it("an unlimited budget (max < 1) never evicts", async () => {
    const budget = createLiveBudget(0);
    const a = island();
    budget.register("a", a as LiveIsland);
    budget.register("b", island() as LiveIsland);
    await settle();
    expect(a.evicted).toBe(0);
  });
});
