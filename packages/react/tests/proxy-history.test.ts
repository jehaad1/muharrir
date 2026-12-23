import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProxyCommitter } from "../src/islands/proxy-history.ts";

const doc = (s: string): never =>
  ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: s }] }],
  }) as never;

describe("EC-NST-30 · proxy history committer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("coalesces a burst of changes into one commit after the pause", () => {
    const commit = vi.fn();
    const proxy = createProxyCommitter(commit, 400);
    proxy.push(doc("a"));
    vi.advanceTimersByTime(300);
    proxy.push(doc("ab"));
    vi.advanceTimersByTime(300);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(doc("ab"), true);
  });

  it("flush commits immediately and only once", () => {
    const commit = vi.fn();
    const proxy = createProxyCommitter(commit, 400);
    proxy.push(doc("x"));
    proxy.flush();
    proxy.flush();
    vi.advanceTimersByTime(1000);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("a huge snapshot is written without a history step (documented cost cap)", () => {
    const commit = vi.fn();
    const proxy = createProxyCommitter(commit, 400, 50);
    proxy.push(doc("y".repeat(200)));
    proxy.flush();
    expect(commit).toHaveBeenCalledWith(expect.anything(), false);
  });

  it("flush with nothing pending does nothing", () => {
    const commit = vi.fn();
    createProxyCommitter(commit).flush();
    expect(commit).not.toHaveBeenCalled();
  });
});
