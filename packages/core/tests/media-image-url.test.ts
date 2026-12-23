// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  build,
  createEditor,
  type MuharrirEditor,
  type Transport,
  type Uploader,
} from "../src/index.ts";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function mk(
  paste: Record<string, unknown> = {},
  uploader = false,
  preset: "blocks" | "mini" = "blocks",
) {
  const sent: string[] = [];
  const transport: Transport = async (req) => {
    sent.push(req.url);
    return { status: 200 };
  };
  const up: Uploader = {
    sign: async (meta) => ({
      url: `https://s3.test/${meta.key}`,
      publicUrl: `https://cdn.test/${meta.key}`,
    }),
  };
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset,
    content: build.doc(build.p(build.text("hi"))),
    paste,
    ...(uploader ? { uploader: up, uploads: { transport } } : {}),
  } as never);
  e.mount(el);
  open.push(e);
  e.selection.set(3);
  return { e, sent };
}
const images = (e: MuharrirEditor): { src?: unknown; alt?: unknown }[] =>
  (
    (
      e.getJSON({ compact: false }) as {
        content?: { type: string; attrs?: Record<string, unknown> }[];
      }
    ).content ?? []
  )
    .filter((n) => n.type === "image")
    .map((n) => n.attrs ?? {});
const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error("timeout");
};

describe("EC-MED-04 · dropping an image URL creates an image (fetch-free), pasting one stays a link", () => {
  it("a dropped image URL becomes an image block pointing at it, with a readable alt", () => {
    const { e } = mk();
    const out = e.clipboard.paste(
      {
        text: "https://example.com/img/my-photo_1.png?w=800",
        uriList: "https://example.com/img/my-photo_1.png?w=800",
      },
      { origin: "drop" },
    );
    expect(out.handledBy).toBe("image-url");
    expect(images(e)).toEqual([
      expect.objectContaining({
        src: "https://example.com/img/my-photo_1.png?w=800",
        alt: "my photo 1",
      }),
    ]);
  });

  it("several dropped URLs make several images in one step; a mix with a non-image stays a link list", () => {
    const { e } = mk();
    e.clipboard.paste({ text: "https://a.test/1.jpg\nhttps://a.test/2.webp" }, { origin: "drop" });
    expect(images(e).map((i) => i.src)).toEqual(["https://a.test/1.jpg", "https://a.test/2.webp"]);
    e.commands.undo();
    expect(images(e)).toHaveLength(0);
    e.clipboard.paste({ text: "https://a.test/1.jpg\nhttps://a.test/page" }, { origin: "drop" });
    expect(images(e)).toHaveLength(0);
  });

  it("pasting an image URL is still a link; `imageUrls: 'link'` and editors without images keep links on drop", () => {
    const pasted = mk();
    expect(pasted.e.clipboard.paste({ text: "https://a.test/1.png" }).handledBy).toBe("link");
    expect(images(pasted.e)).toHaveLength(0);
    const linkOnly = mk({ imageUrls: "link" });
    linkOnly.e.clipboard.paste({ text: "https://a.test/1.png" }, { origin: "drop" });
    expect(images(linkOnly.e)).toHaveLength(0);
    const mini = mk({}, false, "mini");
    mini.e.clipboard.paste({ text: "https://a.test/1.png" }, { origin: "drop" });
    expect(mini.e.getText()).toContain("https://a.test/1.png");
  });

  it("hostile URLs never become images (policy): javascript:, data: SVG, file:", () => {
    const { e } = mk();
    for (const u of [
      "javascript:alert(1)//x.png",
      "data:image/svg+xml,<svg/>x.png",
      "file:///etc/x.png",
    ])
      e.clipboard.paste({ text: u }, { origin: "drop" });
    expect(images(e)).toHaveLength(0);
  });

  it("`rehostImages` copies the image through the uploader; a failing fetch falls back to the URL", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("bad")) throw new TypeError("CORS");
      return new Response(new Uint8Array(PNG), {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { e, sent } = mk({ rehostImages: true }, true);
    const out = e.clipboard.paste(
      { text: "https://a.test/good.png\nhttps://a.test/bad.png" },
      { origin: "drop" },
    );
    expect(out.handledBy).toBe("images-rehost");
    await until(() => images(e).length === 2);
    await until(() => images(e).some((i) => String(i.src).startsWith("https://cdn.test/")));
    expect(sent).toHaveLength(1);
    expect(images(e).map((i) => String(i.src))).toContain("https://a.test/bad.png");
  });
});
