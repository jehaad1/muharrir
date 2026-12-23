// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followPress, type PressDrag } from "../src/ui/press-drag.ts";

const fire = (type: string, x = 0, y = 0): Event => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clientX: x, clientY: y });
  window.dispatchEvent(e);
  return e;
};
const esc = (): KeyboardEvent => {
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  document.body.dispatchEvent(e);
  return e;
};
const press = (pointerType: string, more: Partial<PressDrag> = {}) => {
  const onMove = vi.fn();
  const onEnd = vi.fn();
  followPress(window, { clientX: 0, clientY: 0, pointerType }, { onMove, onEnd, ...more });
  return { onMove, onEnd };
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("followPress", () => {
  it("the mouse drags after five pixels; less is a click", () => {
    const click = press("mouse");
    fire("pointermove", 4, 0);
    fire("pointerup", 4, 0);
    expect(click.onMove).not.toHaveBeenCalled();
    expect(click.onEnd).toHaveBeenCalledWith({ moved: false, apply: true });
    const drag = press("mouse");
    fire("pointermove", 9, 0);
    fire("pointerup", 9, 0);
    expect(drag.onMove).toHaveBeenCalledWith({ x: 9, y: 0 });
    expect(drag.onEnd).toHaveBeenCalledWith({ moved: true, apply: true });
  });

  it("a swiping finger scrolls: the press is given up and scrolling is never blocked", () => {
    const swipe = press("touch");
    expect(fire("touchmove").defaultPrevented).toBe(false);
    fire("pointermove", 0, 20);
    expect(swipe.onEnd).toHaveBeenCalledWith({ moved: false, apply: false });
    vi.advanceTimersByTime(1000);
    fire("pointermove", 0, 60);
    expect(swipe.onMove).not.toHaveBeenCalled();
    expect(fire("touchmove").defaultPrevented).toBe(false);
  });

  it("a resting finger drags, and scrolling waits until it lifts", () => {
    const hold = press("touch");
    vi.advanceTimersByTime(400);
    expect(fire("touchmove").defaultPrevented).toBe(true);
    fire("pointermove", 0, 30);
    expect(hold.onMove).toHaveBeenCalledWith({ x: 0, y: 30 });
    fire("pointerup", 0, 30);
    expect(hold.onEnd).toHaveBeenCalledWith({ moved: true, apply: true });
    expect(fire("touchmove").defaultPrevented).toBe(false);
  });

  it("a finger drags a handle at once", () => {
    const grip = press("touch", { handle: true });
    fire("pointermove", 10, 0);
    expect(grip.onMove).toHaveBeenCalledTimes(1);
    fire("pointercancel");
    expect(grip.onEnd).toHaveBeenCalledWith({ moved: true, apply: false });
  });

  it("Esc cancels and goes no further", () => {
    const drag = press("mouse");
    const outer = vi.fn();
    document.body.addEventListener("keydown", outer);
    fire("pointermove", 20, 0);
    expect(esc().defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();
    expect(drag.onEnd).toHaveBeenCalledWith({ moved: true, apply: false });
    fire("pointerup", 20, 0);
    expect(drag.onEnd).toHaveBeenCalledTimes(1);
    esc();
    expect(outer).toHaveBeenCalledTimes(1); // released: the key is the page's again
    document.body.removeEventListener("keydown", outer);
  });

  it("a release between two frames lands where the pointer is", () => {
    const onFrame = vi.fn();
    press("mouse", { onFrame });
    fire("pointermove", 10, 0);
    fire("pointermove", 90, 0);
    fire("pointerup", 90, 0);
    expect(onFrame).toHaveBeenLastCalledWith({ x: 90, y: 0 }, 0);
  });

  it("the release counts as the last move: an engine may have skipped the moves before it", () => {
    const onFrame = vi.fn();
    const drag = press("mouse", { onFrame });
    fire("pointermove", 10, 0);
    fire("pointerup", 90, 5);
    expect(drag.onMove).toHaveBeenLastCalledWith({ x: 90, y: 5 });
    expect(onFrame).toHaveBeenLastCalledWith({ x: 90, y: 5 }, 0);
    const skipped = press("mouse");
    fire("pointerup", 90, 0);
    expect(skipped.onEnd).toHaveBeenCalledWith({ moved: true, apply: true });
    // A finger that lifts far away without having rested was a swipe, reported once.
    const swipe = press("touch");
    fire("pointerup", 0, 90);
    expect(swipe.onEnd.mock.calls).toEqual([[{ moved: false, apply: false }]]);
  });
});
