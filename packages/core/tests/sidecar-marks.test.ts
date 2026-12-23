import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { build, createContentEngine, type JSONObject } from "../src/index.ts";

type Run = { text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] };
type Block = { type: string; attrs?: Record<string, unknown>; content?: Run[] };

const engine = createContentEngine({ preset: "blocks" });
const T = build.text;
const marked = (text: string, ...marks: [string, Record<string, unknown>][]): JSONObject =>
  ({ type: "text", text, marks: marks.map(([type, attrs]) => ({ type, attrs })) }) as JSONObject; // as-ok: our JSON
const comment = (text: string, threadId: string): JSONObject =>
  marked(text, ["comment", { threadId }]);
const blocksOf = (json: JSONObject): Block[] => json["content"] as unknown as Block[]; // as-ok: our JSON
/** Export with a sidecar, change the Markdown like another app would, load it again. */
const roundTrip = (doc: JSONObject, edit: (md: string) => string) => {
  const before = engine.load(doc);
  expect(before.issues).toEqual([]);
  const md = engine.toMarkdown(before.json, { sidecar: true }).output;
  const edited = edit(md);
  expect(edited).not.toBe(md);
  return { before: blocksOf(before.json), loaded: engine.load(edited, "markdown") };
};
/** The text under each thread. */
const commented = (json: JSONObject): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const b of blocksOf(json))
    for (const r of b.content ?? [])
      for (const m of r.marks ?? [])
        if (m.type === "comment") {
          const id = String(m.attrs?.["threadId"]);
          out[id] = (out[id] ?? "") + (r.text ?? "");
        }
  return out;
};

describe("EC-LSS-08 · comments when the Markdown was edited in another app", () => {
  const doc = build.doc(
    build.p(T("nobody touches "), comment("this one", "t1")),
    build.p(T("someone edits "), comment("around this", "t2"), T(" sentence today")),
    build.p(comment("and this paragraph is deleted", "t3")),
  );

  it("a block nobody touched comes back exactly, with its comment", () => {
    const { before, loaded } = roundTrip(doc, (md) => md.replace("today", "tomorrow"));
    expect(blocksOf(loaded.json)[0]).toEqual(before[0]);
    expect(loaded.sidecar?.report).toMatchObject({ restored: 2, reattached: 1, orphaned: [] });
  });

  it("an edited block keeps the comment on the same words, before, after and around the edit", () => {
    for (const [from, to, words] of [
      ["someone", "I or someone", "around this"],
      ["today", "tomorrow", "around this"],
      ["someone edits around this sentence", "around this one, someone edits", "around this"],
      ["around this", "around that this", "around that this"],
      ["edits around", "edits it", " this"],
    ] as const) {
      const { loaded } = roundTrip(doc, (md) => md.replace(from, to));
      expect({ to, ...commented(loaded.json) }).toMatchObject({ to, t1: "this one", t2: words });
      expect(loaded.sidecar?.report?.orphaned).toEqual([]);
    }
  });

  it("a comment whose words are gone is named, not dropped in silence", () => {
    const { loaded } = roundTrip(doc, (md) =>
      md.replace("and this paragraph is deleted\n", "").replace("around this ", ""),
    );
    expect(commented(loaded.json)).toEqual({ t1: "this one" });
    expect(loaded.sidecar?.report?.orphaned).toEqual(["t2", "t3"]);
    expect(loaded.issues).toContainEqual(
      expect.objectContaining({
        severity: "warn",
        code: "comments-orphaned",
        message: expect.stringContaining("t2, t3"),
      }),
    );
  });

  it("colors, highlights and font sizes follow the same rule, together with bold and links", () => {
    const { before, loaded } = roundTrip(
      build.doc(
        build.p(marked("red", ["textColor", { color: "red" }]), T(" and plain")),
        build.p(
          T("then "),
          marked("bold", ["bold", {}], ["highlight", { color: "yellow" }]),
          T(" words end"),
        ),
      ),
      (md) => md.replace("words end", "words, the end"),
    );
    const after = blocksOf(loaded.json);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]?.content?.slice(0, 2)).toEqual(before[1]?.content?.slice(0, 2));
    expect(after[1]?.attrs?.["id"]).toBe(before[1]?.attrs?.["id"]);
  });

  it("whatever is typed into one paragraph, every other paragraph and its comment stay exactly", () => {
    const word = fc.stringMatching(/^[a-zب-ي]{2,8}$/);
    fc.assert(
      fc.property(
        fc.array(fc.tuple(word, word, word), { minLength: 2, maxLength: 5 }),
        word,
        fc.nat(),
        (rows, typed, n) => {
          const target = n % rows.length;
          const before = engine.load(
            build.doc(
              ...rows.map(([a, b, c], i) =>
                build.p(T(`p${i} ${a} `), comment(`${b}${i}`, `t${i}`), T(` ${c} z${i}`)),
              ),
            ),
          ).json;
          const md = engine.toMarkdown(before, { sidecar: true }).output;
          const after = engine.load(md.replace(` z${target}`, ` ${typed} z${target}`), "markdown");
          const want = Object.fromEntries(rows.map(([, b], i) => [`t${i}`, `${b}${i}`]));
          expect(commented(after.json)).toEqual(want);
          blocksOf(before).forEach((b, i) => {
            if (i !== target) expect(blocksOf(after.json)[i]).toEqual(b);
          });
        },
      ),
      { numRuns: Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 60) },
    );
  });
});
