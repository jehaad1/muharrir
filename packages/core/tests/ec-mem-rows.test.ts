// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { build, createEditor } from "../src/index.ts";

const T = build.text;
const PRESETS = ["inline", "mini", "chat", "comment", "article", "blocks", "document"] as const;

/** Live listeners on the global targets (window, document, body): adds minus removes, by (target, type, callback). */
function trackGlobals() {
  const live = new Map<EventTarget, Set<string>>();
  const ids = new WeakMap<object, number>();
  let next = 0;
  const idOf = (fn: unknown): string => {
    if (typeof fn !== "function" && typeof fn !== "object") return "none";
    if (fn === null) return "none";
    let id = ids.get(fn);
    if (id === undefined) {
      id = next++;
      ids.set(fn, id);
    }
    return String(id);
  };
  const watch = (target: EventTarget): void => {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    vi.spyOn(target, "addEventListener").mockImplementation((type, fn, opts) => {
      const set = live.get(target) ?? new Set();
      set.add(
        `${type}#${idOf(fn)}#${typeof opts === "object" ? Boolean(opts?.capture) : Boolean(opts)}`,
      );
      live.set(target, set);
      add(type, fn, opts);
    });
    vi.spyOn(target, "removeEventListener").mockImplementation((type, fn, opts) => {
      live
        .get(target)
        ?.delete(
          `${type}#${idOf(fn)}#${typeof opts === "object" ? Boolean(opts?.capture) : Boolean(opts)}`,
        );
      remove(type, fn, opts);
    });
  };
  watch(window);
  watch(document);
  watch(document.body);
  return {
    count: (): number => [...live.values()].reduce((n, s) => n + s.size, 0),
    types: (): string[] =>
      [...live.values()].flatMap((s) => [...s].map((k) => k.split("#")[0] ?? "")),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("EC-MEM-01 · creating and destroying editors leaves nothing behind", () => {
  it("the tracker sees real listeners: a mounted editor registers some, and a leaked one is counted", () => {
    const globals = trackGlobals();
    const base = globals.count();
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({ preset: "blocks", content: build.doc(build.p(T("hi"))) });
    e.mount(el);
    expect(globals.count()).toBeGreaterThan(base); // ProseMirror listens to selectionchange on the document
    e.destroy();
    expect(globals.count()).toBe(base);
    document.addEventListener("keydown", () => undefined); // a deliberate leak
    expect(globals.count()).toBe(base + 1);
  });

  for (const preset of PRESETS) {
    it(`${preset}: 100 mount/destroy cycles keep the global listener count and the DOM where they started`, () => {
      const globals = trackGlobals();
      const cycle = (): void => {
        const el = document.createElement("div");
        document.body.append(el);
        const e = createEditor({ preset, content: build.doc(build.p(T("hello"))) });
        e.mount(el);
        e.selection.set(2);
        e.tiptap.commands.insertContent("x");
        e.destroy();
        el.remove();
      };
      cycle(); // warm up one-time lazy state
      const baseline = globals.count();
      const nodes = document.getElementsByTagName("*").length;
      for (let i = 0; i < 100; i++) cycle();
      expect(globals.count(), globals.types().join(",")).toBe(baseline);
      expect(document.getElementsByTagName("*").length).toBe(nodes);
    });
  }

  it("two editors alive at once do not share or steal listeners: destroying one leaves the other fully working", () => {
    const a = createEditor({ preset: "blocks", content: build.doc(build.p(T("a"))) });
    const b = createEditor({ preset: "blocks", content: build.doc(build.p(T("b"))) });
    for (const e of [a, b]) {
      const el = document.createElement("div");
      document.body.append(el);
      e.mount(el);
    }
    a.destroy();
    b.selection.set(2);
    b.tiptap.commands.insertContent("!");
    expect(b.getText()).toBe("b!");
    b.destroy();
  });
});
