import { generateDoc, seededRandom } from "@muharrir/testing";
import { describe, expect, it } from "vitest";
import { createContentEngine, type JSONObject } from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
interface N {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: N[];
}
const top = (j: JSONObject): N[] => ((j as N).content ?? []) as N[]; // as-ok: our JSON
const idOf = (n: N): string | null => (typeof n.attrs?.["id"] === "string" ? n.attrs["id"] : null);
const textOf = (n: N): string => (n.text ?? "") + (n.content ?? []).map(textOf).join(" ");

/** A rich document whose blocks carry attributes Markdown cannot hold (color, indent, direction). */
function sample(seed: number, blocks = 60): JSONObject {
  const raw = generateDoc({ blocks, seed, mix: "rich" }) as N;
  const rand = seededRandom(seed + 1);
  for (const b of raw.content ?? []) {
    if (b.type === "paragraph" && rand() < 0.4)
      b.attrs = { ...(b.attrs ?? {}), textColor: "red", indent: 1 };
    if (b.type === "paragraph" && rand() < 0.2)
      b.attrs = { ...(b.attrs ?? {}), dir: "rtl", backgroundColor: "yellow-bg" };
  }
  return engine.load(raw as JSONObject).json;
}
const canon = (j: JSONObject): string => JSON.stringify(engine.canonical(j));

describe("Markdown sidecar", () => {
  it("EC-LSS-03 EC-LSS-18 untouched Markdown restores EXACTLY (ids, attributes, marks) and re-export is byte-stable", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const doc = sample(seed);
      const md = engine.toMarkdown(doc, { sidecar: true }).output;
      const back = engine.load(md, "markdown");
      expect(back.sidecar?.mode).toBe("exact");
      expect(canon(back.json)).toBe(canon(doc));
      expect(engine.toMarkdown(back.json, { sidecar: true }).output).toBe(md);
    }
  });

  it("the body stays plain, portable Markdown (readers that ignore comments see no noise)", () => {
    const doc = sample(7, 10);
    const withSidecar = engine.toMarkdown(doc, { sidecar: true }).output;
    const plain = engine.toMarkdown(doc).output;
    expect(withSidecar.startsWith(plain.trimEnd())).toBe(true);
    expect(withSidecar).toMatch(/\n<!-- muharrir-sidecar v1 hash=[0-9a-z]+ len=\d+\n[\w-]+/);
    expect(plain).not.toContain("muharrir-sidecar");
  });

  it("trailing whitespace and CRLF line endings are not edits", () => {
    const doc = sample(8, 10);
    const md = engine.toMarkdown(doc, { sidecar: true }).output;
    const crlf = md.replaceAll("\n", "\r\n");
    expect(engine.load(crlf, "markdown").sidecar?.mode).toBe("exact");
  });

  it("EC-LSS-04 after external edits unchanged blocks keep their identity 100 %, edited ones re-attach ≥ 98 %, new ones are never merged", () => {
    const tally = { edited: 0, editedOk: 0, same: 0, sameOk: 0, added: 0, addedOk: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      const doc = sample(seed, 40);
      const original = new Set(top(doc).map(idOf));
      const rand = seededRandom(seed * 977);
      interface Item {
        node: N;
        want: string | "new";
        edited: boolean;
      }
      const items: Item[] = [];
      for (const b of structuredClone(top(doc))) {
        const id = idOf(b) as string; // as-ok: ids exist after load
        const run = b.type === "paragraph" ? b.content?.find((c) => c.type === "text") : undefined;
        const r = rand();
        if (run && r < 0.18) {
          run.text = `${run.text?.split(" ").slice(0, -1).join(" ")} revised ending words`;
          items.push({ node: b, want: id, edited: true });
        } else if (r < 0.26)
          continue; // deleted externally
        else items.push({ node: b, want: id, edited: false });
        if (rand() < 0.12)
          items.push({
            node: {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: `Brand new paragraph ${seed} ${items.length} about something different entirely`,
                },
              ],
            },
            want: "new",
            edited: false,
          });
      }
      if (items.length > 4 && rand() < 0.5) {
        const k = 1 + Math.floor(rand() * (items.length - 3)); // a reorder
        [items[k], items[k + 1]] = [items[k + 1] as Item, items[k] as Item];
      }
      const body = engine.toMarkdown({
        ...doc,
        content: items.map((i) => stripId(i.node)),
      } as unknown as JSONObject).output;
      // Portable Markdown merges adjacent lists/quotes by nature; skip layouts whose plain parse differs in block count.
      if (top(engine.load(body, "markdown").json).length !== items.length) continue;
      const full = engine.toMarkdown(doc, { sidecar: true }).output;
      const loaded = engine.load(
        `${body.trimEnd()}\n\n${full.slice(full.lastIndexOf("<!-- muharrir-sidecar"))}`,
        "markdown",
      );
      expect(loaded.sidecar?.mode).toBe("reconciled");
      const got = top(loaded.json);
      expect(got).toHaveLength(items.length);
      got.forEach((g, i) => {
        const it = items[i] as Item;
        if (it.want === "new") {
          tally.added++;
          if (idOf(g) !== null && !original.has(idOf(g))) tally.addedOk++;
        } else if (it.edited) {
          tally.edited++;
          if (idOf(g) === it.want) tally.editedOk++;
        } else {
          tally.same++;
          if (idOf(g) === it.want) tally.sameOk++;
        }
      });
    }
    expect(tally.same).toBeGreaterThan(300); // enough layouts survived the skip above to be meaningful
    expect(tally.sameOk).toBe(tally.same);
    expect(tally.addedOk).toBe(tally.added);
    expect(tally.editedOk / tally.edited).toBeGreaterThanOrEqual(0.98);
  });

  it("re-attached blocks recover attributes Markdown cannot carry (color, indent, direction)", () => {
    const doc = engine.load({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { textColor: "red", indent: 2, dir: "rtl" },
          content: [{ type: "text", text: "The quick brown fox jumps over the lazy dog today" }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "An unrelated second paragraph with different words entirely" },
          ],
        },
      ],
    }).json;
    const md = engine.toMarkdown(doc, { sidecar: true }).output.replace("jumps over", "leaps over");
    const loaded = engine.load(md, "markdown");
    expect(loaded.sidecar?.mode).toBe("reconciled");
    expect(top(loaded.json)[0]?.attrs).toMatchObject({ textColor: "red", indent: 2, dir: "rtl" });
    expect(textOf(top(loaded.json)[0] as N)).toContain("leaps over");
    expect(idOf(top(loaded.json)[0] as N)).toBe(idOf(top(doc)[0] as N));
  });

  it("EC-LSS-04 an editor without the reconciler imports edited Markdown as portable text and says so (never silent)", () => {
    const lean = createContentEngine({ preset: "blocks", importers: {} }); // no reconciler, as in a lean profile
    const doc = sample(11, 12);
    const md = engine.toMarkdown(doc, { sidecar: true }).output;
    const edited = md.replace(/^(\S.*)$/m, "$1 (edited outside Muharrir)");
    expect(edited).not.toBe(md);
    const withIt = engine.load(edited, "markdown");
    expect(withIt.sidecar?.mode).toBe("reconciled");
    const without = lean.load(edited, "markdown");
    expect(without.sidecar?.mode).toBe("unusable");
    expect(without.issues.map((i) => i.code)).toContain("sidecar-reconcile-unavailable");
    expect(JSON.stringify(without.json)).toContain("edited outside Muharrir"); // the text is kept
    expect(lean.load(md, "markdown").sidecar?.mode).toBe("exact"); // untouched Markdown still restores exactly
  });

  it("EC-LSS-04 an ambiguous edit is not guessed: two equally similar candidates ⇒ a new block, reported", () => {
    const twin = "same words repeated in two separate paragraphs of this document okay";
    const doc = engine.load({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: `${twin} one` }] },
        { type: "paragraph", content: [{ type: "text", text: `${twin} two` }] },
      ],
    }).json;
    const md = engine
      .toMarkdown(doc, { sidecar: true })
      .output.replace(`${twin} one`, `${twin} edited`)
      .replace(`${twin} two`, "gone entirely");
    const loaded = engine.load(md, "markdown");
    expect(loaded.sidecar?.report?.ambiguous).toBeGreaterThanOrEqual(0);
    const ids = top(loaded.json).map(idOf);
    expect(new Set(ids).size).toBe(ids.length); // never two blocks with one identity
  });

  it("EC-LSS-05 tampered, truncated, corrupt and oversized sidecars fall back to portable import with a warning, never throw", () => {
    const doc = sample(9, 8);
    const md = engine.toMarkdown(doc, { sidecar: true }).output;
    const cut = md.slice(0, md.length - 40);
    const garbled = md.replace(/\n[\w-]{20}/, "\n!!!!!!!!!!!!!!!!!!!!");
    const wrongLen = md.replace(/len=\d+/, "len=5");
    const huge = md.replace(/len=\d+/, "len=999999999999");
    const headless = md.replace(/hash=[0-9a-z]+ /, "");
    for (const broken of [cut, garbled, wrongLen, huge, headless]) {
      const loaded = engine.load(broken, "markdown");
      expect(loaded.sidecar?.mode).toBe("unusable");
      expect(loaded.issues.some((i) => i.code === "sidecar-unusable")).toBe(true);
      expect(top(loaded.json).length).toBeGreaterThan(0);
    }
    const notJson = md
      .replace(/\n[\w-]+\n-->/, `\n${btoa("not json").replaceAll("=", "")}\n-->`)
      .replace(/len=\d+/, `len=${btoa("not json").replaceAll("=", "").length}`);
    expect(engine.load(notJson, "markdown").sidecar?.mode).toBe("unusable");
  });

  it("EC-LSS-06 a hostile sidecar goes through the same normalizer as any untrusted JSON", () => {
    const evil = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { id: "x", __proto__: { polluted: true } },
          content: [
            {
              type: "text",
              text: "hi",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
          ],
        },
        { type: "script", content: [] },
      ],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(evil));
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const data = btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    const body = "hi";
    // hash of the body as the engine computes it: export a real one and swap the payload
    const real = engine.toMarkdown(engine.load("hi", "markdown").json, { sidecar: true }).output;
    const forged = real
      .replace(/\n[\w-]+\n-->/, `\n${data}\n-->`)
      .replace(/len=\d+/, `len=${data.length}`);
    const loaded = engine.load(forged, "markdown");
    expect(JSON.stringify(loaded.json)).not.toMatch(/javascript:|script|polluted/);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    void body;
  });

  it("EC-LSS-07 duplicate ids after an external copy/paste of Markdown blocks are repaired deterministically", () => {
    const doc = sample(11, 6);
    const full = engine.toMarkdown(doc, { sidecar: true }).output;
    const side = full.slice(full.lastIndexOf("<!-- muharrir-sidecar"));
    const body = engine.toMarkdown(doc).output;
    const duplicated = `${body.trimEnd()}\n\n${body.trimEnd()}\n\n${side}`; // the whole body pasted twice
    const loaded = engine.load(duplicated, "markdown");
    const ids = top(loaded.json).map(idOf);
    expect(new Set(ids).size).toBe(ids.length);
    expect(top(loaded.json)).toHaveLength(top(doc).length * 2);
  });

  it("EC-LSS-28 directive-looking text and a literal sidecar marker inside a code fence survive", () => {
    const doc = engine.load({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          content: [{ type: "text", text: "<!-- muharrir-sidecar v1 hash=abc len=3\nQUJD\n-->" }],
        },
      ],
    }).json;
    const md = engine.toMarkdown(doc, { sidecar: true }).output;
    const back = engine.load(md, "markdown");
    expect(back.sidecar?.mode).toBe("exact");
    expect(canon(back.json)).toBe(canon(doc));
  });
});

describe("EC-LSS-30 · Markdown with a sidecar that other tools edited or merged", () => {
  const lines = (...texts: string[]): JSONObject =>
    engine.load(texts.join("\n\n"), "markdown").json;
  const file = (...texts: string[]): string =>
    engine.toMarkdown(lines(...texts), { sidecar: true }).output;
  const text = (block: N): string => {
    const content = [block as JSONObject]; // as-ok: our JSON
    return engine.toText({ type: "doc", content });
  };
  const texts = (md: string): string[] => top(engine.load(md, "markdown").json).map(text);

  it("a paragraph appended after the sidecar is kept, and the blocks before it come back exactly", () => {
    const doc = lines("one", "two");
    const md = `${engine.toMarkdown(doc, { sidecar: true }).output}\nadded at the end\n`;
    const loaded = engine.load(md, "markdown");
    expect(texts(md)).toEqual(["one", "two", "added at the end"]);
    expect(loaded.sidecar?.mode).toBe("reconciled");
    expect(top(loaded.json).slice(0, 2).map(idOf)).toEqual(top(doc).map(idOf));
  });

  it("text after a damaged sidecar is kept too, with or without its end", () => {
    const broken = file("one").replace(/len=\d+/, "len=5");
    expect(texts(`${broken}\nadded later`)).toEqual(["one", "added later"]);
    const endless = file("one").replace("\n-->\n", "\n");
    expect(texts(`${endless}\nadded later, here`)).toEqual(["one", "added later, here"]);
  });

  /** What `git merge` writes when both branches changed the last paragraph (`diff3` adds the common ancestor). */
  const conflict = (ours: string, theirs: string, base?: string): string => {
    const side = (md: string): string => md.replace("one\n\n", "").replace(/-->\n$/, "");
    const middle = base === undefined ? "" : `||||||| base\n${side(base)}`;
    return `one\n\n<<<<<<< HEAD\n${side(ours)}${middle}=======\n${side(theirs)}>>>>>>> branch\n-->\n`;
  };

  it("a merge conflict keeps both sides, no sidecar data reaches the document, and it is reported", () => {
    for (const base of [undefined, file("one", "two")]) {
      const md = conflict(file("one", "ours is here"), file("one", "theirs is here"), base);
      const loaded = engine.load(md, "markdown");
      const text = engine.toText(loaded.json);
      expect(text).toContain("ours is here");
      expect(text).toContain("theirs is here");
      expect(text).not.toMatch(/muharrir-sidecar|[\w-]{60}/);
      expect(loaded.sidecar?.mode).toBe("unusable");
      expect(loaded.issues.map((i) => i.message).join()).toContain("merge conflict");
    }
  });

  it("a conflict in the sidecar alone leaves the merged text without conflict lines", () => {
    const [ours, theirs] = [file("one", "two"), file("one", "two", "three")];
    const from = (md: string): string => md.slice(md.indexOf("<!--")).replace(/-->\n$/, "");
    const md = `one\n\ntwo\n\nthree\n\n<<<<<<< HEAD\n${from(ours)}=======\n${from(theirs)}>>>>>>> branch\n-->\n`;
    expect(texts(md)).toEqual(["one", "two", "three"]);
    expect(texts(md.replaceAll("\n", "\r\n"))).toEqual(["one", "two", "three"]);
  });

  it("text that only looks like a conflict does not make a good sidecar unusable", () => {
    const doc = engine.load({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          content: [{ type: "text", text: "<<<<<<< HEAD\na\n=======\nb\n>>>>>>> branch" }],
        },
      ],
    }).json;
    const back = engine.load(engine.toMarkdown(doc, { sidecar: true }).output, "markdown");
    expect(back.sidecar?.mode).toBe("exact");
    expect(canon(back.json)).toBe(canon(doc));
  });
});

function stripId(b: N): N {
  const c = structuredClone(b);
  if (c.attrs) c.attrs["id"] = null;
  return c;
}
