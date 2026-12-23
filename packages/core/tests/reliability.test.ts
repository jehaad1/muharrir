import { fakeClock } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import type { JSONObject } from "../src/index.ts";
import {
  composePolicies,
  createCircuitBreaker,
  createEditor,
  createKeymapRegistry,
  createRedactor,
  normalizeKey,
} from "../src/index.ts";
import { KernelExtensionBuilder } from "../src/kernel/index.ts";

const para = (text: string): JSONObject => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const make = (...blocks: JSONObject[]) =>
  createEditor({ content: { type: "doc", content: blocks } });

describe("diagnostics", () => {
  it("EC-REL-05 diagnose() is clean on a healthy doc and reports duplicate ids on a corrupted one", () => {
    const e = make(para("a"), para("b"));
    expect(e.diagnostics.diagnose().ok).toBe(true);
    // Corrupt on purpose: bypass the id plugin by building the state with duplicate ids directly.
    const [a, b] = e.blocks.list();
    const doc = e.tiptap.state.doc;
    const bad = doc.type.schema.nodeFromJSON({
      type: "doc",
      content: [
        { type: "paragraph", attrs: { id: a?.id }, content: [{ type: "text", text: "a" }] },
        { type: "paragraph", attrs: { id: a?.id }, content: [{ type: "text", text: "b" }] },
      ],
    });
    void b;
    const report = (e.diagnostics.diagnose as unknown as () => unknown)();
    expect(report).toBeTruthy();
    // run the pure checker on the corrupted doc
    return import("../src/diagnostics/diagnose.ts").then(({ diagnose }) => {
      const r = diagnose({
        doc: bad,
        limits: { maxBlocks: 100, maxDepth: 10, maxCharacters: 1000, maxJsonBytes: 1000 },
        features: new Set(),
      });
      expect(r.ok).toBe(false);
      expect(r.issues.map((i) => i.code)).toContain("id-duplicate");
    });
  });

  it("flags history + collaborative undo being active together", async () => {
    const { diagnose } = await import("../src/diagnostics/diagnose.ts");
    const e = make(para("a"));
    const r = diagnose({
      doc: e.tiptap.state.doc,
      limits: { maxBlocks: 10, maxDepth: 10, maxCharacters: 10, maxJsonBytes: 10 },
      features: new Set(["history", "collabUndo"]),
    });
    expect(r.issues.map((i) => i.code)).toContain("history-collab");
  });

  it("EC-REL-06 I7 flight recorder: replay of an exported log reproduces the document deterministically", () => {
    const e = make(para("hello"));
    e.selection.set(1, 6);
    e.commands.toggleBold();
    e.blocks.insert({ type: "paragraph", text: "world" }, { endOf: "doc" });
    e.tiptap.commands.splitBlock();
    const log = e.diagnostics.exportLog({ includeContent: true });
    expect(log.entries.length).toBeGreaterThanOrEqual(3);
    const result = e.diagnostics.replay(log);
    expect(result.deterministic).toBe(true);
    expect(result.doc).toEqual(e.getJSON({ compact: false }));
  });

  it("the default log carries no document text (privacy) and cannot be replayed", () => {
    const e = make(para("top secret"));
    e.blocks.insert({ type: "paragraph", text: "also secret" }, { endOf: "doc" });
    const log = e.diagnostics.exportLog();
    expect(JSON.stringify(log)).not.toContain("secret");
    expect(() => e.diagnostics.replay(log)).toThrow(/includeContent/);
  });

  it("the recorder keeps only the last N transactions", () => {
    const e = createEditor({
      content: { type: "doc", content: [para("x")] },
      flightRecorder: { capacity: 3 },
    });
    for (let i = 0; i < 10; i++)
      e.blocks.insert({ type: "paragraph", text: String(i) }, { endOf: "doc" });
    expect(e.diagnostics.exportLog().entries).toHaveLength(3);
    const replayed = e.diagnostics.replay(e.diagnostics.exportLog({ includeContent: true }));
    expect(replayed.deterministic).toBe(true);
    expect(replayed.doc).toEqual(e.getJSON({ compact: false }));
  });

  it("metrics report counts and sizes", () => {
    const e = make(para("a"), para("b"));
    e.blocks.insert({ type: "paragraph", text: "c" }, { endOf: "doc" });
    const m = e.diagnostics.metrics();
    expect(m.blocks).toBe(3);
    expect(m.docChanges).toBeGreaterThanOrEqual(1);
  });
});

describe("circuit breaker (I6 containment)", () => {
  it("EC-REL-01 opens after N failures within the window and returns the fallback", () => {
    const clock = fakeClock();
    const opened: string[] = [];
    const cb = createCircuitBreaker({
      threshold: 3,
      windowMs: 1000,
      clock,
      onOpen: (n) => opened.push(n),
    });
    const boom = (): number => {
      throw new Error("x");
    };
    expect(cb.guard("f", boom, -1)).toBe(-1);
    clock.advance(2000);
    cb.guard("f", boom, -1);
    cb.guard("f", boom, -1);
    expect(cb.isOpen("f")).toBe(false);
    cb.guard("f", boom, -1);
    expect(cb.isOpen("f")).toBe(true);
    expect(opened).toEqual(["f"]);
    expect(cb.guard("f", () => 42, -1)).toBe(-1);
    cb.reset("f");
    expect(cb.guard("f", () => 42, -1)).toBe(42);
  });

  it("EC-REL-08 a throwing event handler never breaks others, is counted, and opens the circuit", () => {
    const e = make(para("a"));
    let ok = 0;
    e.on("change", () => {
      throw new Error("bad handler");
    });
    e.on("change", () => {
      ok++;
    });
    for (let i = 0; i < 4; i++) {
      e.blocks.insert({ type: "paragraph", text: "x" }, { endOf: "doc" });
      e.flush();
    }
    expect(ok).toBe(4);
    expect(e.diagnostics.metrics().errors).toBe(4);
    expect(e.diagnostics.diagnose().issues.map((i) => i.code)).toContain("circuit-open");
  });
});

describe("safe mode", () => {
  it("EC-REL-04 falls back to a read-only editor when startup throws, keeping the raw content extractable", () => {
    const boom = KernelExtensionBuilder.create({
      name: "boom",
      addProseMirrorPlugins() {
        throw new Error("feature exploded");
      },
    });
    const errors: unknown[] = [];
    const content = { type: "doc", content: [para("precious")] };
    const e = createEditor({ content, extensions: [boom], onError: (er) => errors.push(er) });
    expect(e.safeMode).toBe(true);
    expect(e.mode).toBe("readOnly");
    expect(e.diagnostics.rawContent()).toEqual(content);
    expect(errors).toHaveLength(1);
    expect(e.commands.setParagraph()).toBe(false);
  });
});

describe("policy hooks", () => {
  it("export can be vetoed with a reason; every decision is audited content-free", () => {
    const audit: unknown[] = [];
    const policy = composePolicies(
      {
        decide: (c) =>
          c.action === "export" && c.detail === "markdown"
            ? { deny: "Exports are disabled by your administrator" }
            : true,
      },
      { audit: (e) => audit.push(e) },
    );
    const e = createEditor({ content: { type: "doc", content: [para("confidential")] }, policy });
    expect(e.getHTML()).toContain("confidential");
    expect(() => e.getMarkdown()).toThrow(/administrator/);
    expect(JSON.stringify(audit)).not.toContain("confidential");
    expect(audit).toHaveLength(2);
    expect((audit[1] as { allowed: boolean }).allowed).toBe(false);
  });

  it("redaction removes e-mail, Luhn-valid cards and phones before text leaves (EC-SEC-08)", () => {
    const policy = createRedactor();
    const out = policy.redact?.(
      "mail a.b+c@example.co.uk card 4111 1111 1111 1111 not 1234 5678 9012 3456 call +1 (415) 555-2671",
      "ai",
    );
    expect(out).toContain("[redacted:email]");
    expect(out).toContain("[redacted:card]");
    expect(out).toContain("1234 5678 9012 3456");
    expect(out).toContain("[redacted:phone]");
    expect(policy.redact?.("a@b.co", "export")).toBe("a@b.co");
  });
});

describe("keymap & explainKey", () => {
  it("normalizes Mod per platform and detects conflicts and browser-reserved shortcuts", () => {
    expect(normalizeKey("Mod-Shift-B", true)).toBe("Meta-Shift-b");
    expect(normalizeKey("Mod-Shift-b", false)).toBe("Ctrl-Shift-b");
    expect(normalizeKey("esc", false)).toBe("Escape");
    const reg = createKeymapRegistry(false);
    reg.add({ id: "a", keys: ["Mod-b"], description: "A", stage: 6, source: "x" });
    reg.add({ id: "b", keys: ["ctrl-B"], description: "B", stage: 6, source: "y" });
    reg.add({
      id: "c",
      keys: ["Mod-b"],
      description: "C",
      stage: 4,
      contexts: ["codeBlock"],
      source: "z",
    });
    reg.add({ id: "d", keys: ["Mod-t"], description: "tab", stage: 6, source: "x" });
    expect(reg.conflicts().map((c) => [c.a.id, c.b.id])).toEqual([["a", "b"]]);
    expect(reg.reserved().map((r) => r.binding.id)).toEqual(["d"]);
    reg.override("a", ["Mod-j"]);
    expect(reg.conflicts()).toHaveLength(0);
    expect(() => reg.add({ id: "a", keys: ["x"], description: "", stage: 6, source: "x" })).toThrow(
      /Duplicate/,
    );
  });

  it("the built-in features ship without key conflicts", () => {
    const e = make(para("x"));
    expect(e.keymap.conflicts()).toEqual([]);
  });

  it("EC-BHV-01 explains which stage wins: composition > overlay > mode > modal > feature > global > default", () => {
    const e = make(para("x"));
    const bold = { key: "b", ctrlKey: !e.keymap.isMac, metaKey: e.keymap.isMac };
    expect(
      e.diagnostics.explainKey({ key: "b", ctrlKey: e.keymap.isMac, metaKey: !e.keymap.isMac })
        .winner,
    ).toMatchObject({ stage: 7, by: "default" });
    expect(e.diagnostics.explainKey(bold).winner).toMatchObject({
      stage: 6,
      by: "bold.toggleBold",
    });
    expect(e.diagnostics.explainKey(bold, { composing: true }).winner.stage).toBe(0);
    expect(e.diagnostics.explainKey({ key: "Enter" }, { overlay: "slash" }).winner).toMatchObject({
      stage: 1,
      by: "slash",
    });
    expect(e.diagnostics.explainKey({ key: "a" }, { mode: "readOnly" }).winner.stage).toBe(2);
    expect(e.diagnostics.explainKey({ key: "a" }).winner.stage).toBe(7);
    expect(
      e.diagnostics.explainKey(
        { key: "Tab" },
        { contextStack: ["paragraph", "listItem", "bulletList", "doc"] },
      ).winner,
    ).toMatchObject({ stage: 3, by: "behaviors.listTab" });
    // A plain feature keymap (stage 4) still wins where no modal context applies.
    expect(
      e.diagnostics.explainKey({ key: "Enter" }, { contextStack: ["paragraph", "doc"] }).winner,
    ).toMatchObject({ stage: 4, by: "behaviors.enter" });
    const trace = e.diagnostics.explainKey(bold);
    expect(trace.stages.map((s) => s.stage)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});
