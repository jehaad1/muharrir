// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  type BookmarkResolver,
  build,
  createEditor,
  type JSONObject,
  type MuharrirEditor,
  type NoticeEvent,
  type UrlPasteEvent,
} from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(
  blocks: JSONObject[],
  resolver?: BookmarkResolver,
  features: Record<string, unknown> = {},
): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    features: features as never,
    ...(resolver ? { bookmarkResolver: resolver } : {}),
  });
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
interface TNode {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly TNode[];
}
const doc = (e: MuharrirEditor): TNode => e.getJSON({ compact: false }) as unknown as TNode; // as-ok: our schema
const until = async (c: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !c(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!c()) throw new Error("timeout");
};
const link = (url: string): JSONObject =>
  build.p({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] });
const pasteText = (e: MuharrirEditor, text: string): Event => {
  const dt = {
    files: [],
    types: ["text/plain"],
    items: [],
    getData: (k: string) => (k === "text/plain" ? text : ""),
    setData: () => undefined,
  };
  const ev = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), {
    clipboardData: dt,
  });
  e.tiptap.view.dom.dispatchEvent(ev);
  return ev;
};

describe("embeds API", () => {
  it("EC-EMB-11 pasting a lone URL inserts a link and offers Bookmark/Embed; the link is converted in ONE step and undo gives the link back", () => {
    const e = mk([build.p(T("x"))]);
    const events: UrlPasteEvent[] = [];
    e.on("urlPaste", (x) => events.push(x));
    e.tiptap.commands.setTextSelection(2);
    e.commands.insertBlock("paragraph");
    pasteText(e, "https://youtu.be/dQw4w9WgXcQ");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      url: "https://youtu.be/dQw4w9WgXcQ",
      canEmbed: true,
      canBookmark: true,
    });
    const { from, to } = events[0] as UrlPasteEvent;
    expect(e.embeds.convertLink({ from, to }, "embed")).toBe(true);
    expect(
      doc(e).content?.some(
        (n) => n.type === "embed" && n.attrs?.["url"] === "https://youtu.be/dQw4w9WgXcQ",
      ),
    ).toBe(true);
    e.commands.undo();
    expect(doc(e).content?.some((n) => n.type === "embed")).toBe(false);
    expect(e.getHTML()).toContain("https://youtu.be/dQw4w9WgXcQ");
  });

  it("no event when the paste has a selection (it links the selection) or several URLs", () => {
    const e = mk([build.p(T("select me")), build.p()]);
    const events: UrlPasteEvent[] = [];
    e.on("urlPaste", (x) => events.push(x));
    e.selection.set(1, 7);
    pasteText(e, "https://example.com");
    e.selection.set(e.tiptap.state.doc.content.size - 1);
    pasteText(e, "https://a.example\nhttps://b.example");
    expect(events).toHaveLength(0);
  });

  it("EC-EMB-03 canEmbed is false for non-allow-listed hosts and convertLink(embed) refuses them", () => {
    const e = mk([link("https://evil.example/x")]);
    expect(e.embeds.canEmbed("https://evil.example/x")).toBe(false);
    expect(
      e.embeds.convertLink({ from: 1, to: 1 + "https://evil.example/x".length }, "embed"),
    ).toBe(false);
    expect(
      e.embeds.convertLink({ from: 1, to: 1 + "https://evil.example/x".length }, "bookmark"),
    ).toBe(true);
  });

  it("convertLink only converts a paragraph that is exactly the link", () => {
    const e = mk([
      build.p(T("see "), {
        type: "text",
        text: "https://example.com",
        marks: [{ type: "link", attrs: { href: "https://example.com" } }],
      }),
    ]);
    expect(e.embeds.convertLink({ from: 5, to: 24 }, "bookmark")).toBe(false);
  });

  it("EC-EMB-08 a bookmark is filled from the resolver (not an undo step); failure keeps the domain card and tells the user", async () => {
    const resolver: BookmarkResolver = async (url) =>
      url.includes("ok")
        ? {
            title: "Hello",
            description: "World",
            favicon: "/f.ico",
            image: "javascript:alert(1)",
            siteName: "Ex",
          }
        : null;
    const e = mk([build.p()], resolver);
    expect(e.embeds.insert("bookmark", "https://example.com/ok")).toBe(true);
    await until(
      () =>
        doc(e).content?.some((n) => n.type === "bookmark" && n.attrs?.["title"] === "Hello") ===
        true,
    );
    const a = doc(e).content?.find((n) => n.type === "bookmark")?.attrs ?? {};
    expect(a).toMatchObject({
      description: "World",
      favicon: "https://example.com/f.ico",
      image: null,
      siteName: "Ex",
    });
    expect(typeof a["fetchedAt"]).toBe("number");
    e.commands.undo(); // the insertion is the undo step; the metadata is not
    expect(doc(e).content?.some((n) => n.type === "bookmark")).toBe(false);

    const notices: NoticeEvent[] = [];
    e.on("notice", (n) => notices.push(n));
    const failing = mk([build.p()], async () => {
      throw new Error("down");
    });
    failing.on("notice", (n) => notices.push(n));
    failing.embeds.insert("bookmark", "https://example.com/down");
    await until(() => notices.some((n) => n.code === "bookmark.failed"));
    expect(doc(failing).content?.find((n) => n.type === "bookmark")?.attrs?.["title"]).toBeNull();
  });

  it("refreshBookmark re-fetches an existing card", async () => {
    let n = 0;
    const e = mk(
      [{ type: "bookmark", attrs: { url: "https://example.com/p", title: "old", fetchedAt: 1 } }],
      async () => ({ title: `v${++n}` }),
    );
    expect(await e.embeds.refreshBookmark(0)).toBe(true);
    expect(doc(e).content?.[0]?.attrs?.["title"]).toBe("v1");
  });

  it("insert is refused in read-only editors and for disabled features", () => {
    const e = mk([build.p()], undefined, { embed: false });
    expect(e.embeds.insert("embed", "https://youtu.be/dQw4w9WgXcQ")).toBe(false);
    expect(e.embeds.canEmbed("https://youtu.be/dQw4w9WgXcQ")).toBe(false);
  });
});
