// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  type MuharrirEditor,
  sha256Hex,
  type Transport,
  type Uploader,
} from "../src/index.ts";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const png = (): File => new File([new Uint8Array(PNG)], "a.png", { type: "image/png" });

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

function setup(beforeUpload: Uploader["beforeUpload"]) {
  const sent: string[] = [];
  const signed: string[] = [];
  const transport: Transport = async (req) => {
    sent.push(req.url);
    return { status: 200 };
  };
  const uploader: Uploader = {
    sign: async (meta) => {
      signed.push(meta.key);
      return { url: `https://s3.test/${meta.key}`, publicUrl: `https://cdn.test/${meta.key}` };
    },
    ...(beforeUpload ? { beforeUpload } : {}),
  };
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p()),
    uploader,
    uploads: { transport },
  });
  e.mount(el);
  open.push(e);
  return { e, sent, signed };
}

const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error("timeout");
};
const srcs = (e: MuharrirEditor): unknown[] =>
  (
    (
      e.getJSON({ compact: false }) as {
        content?: { type: string; attrs?: Record<string, unknown> }[];
      }
    ).content ?? []
  )
    .filter((n) => n.type === "image")
    .map((n) => n.attrs?.["src"]);

describe("EC-MED-28 · identical files are not uploaded twice (`beforeUpload`)", () => {
  it("a known object completes instantly with its URL: nothing is signed or sent", async () => {
    const { e, sent, signed } = setup(async () => ({ url: "https://cdn.test/existing.png" }));
    await e.uploads.insertFiles([png()]);
    await until(() => srcs(e)[0] === "https://cdn.test/existing.png");
    expect(sent).toEqual([]);
    expect(signed).toEqual([]);
    expect(e.uploads.list()[0]).toMatchObject({ status: "done", deduped: true });
  });

  it("no hit, a throwing hook or a disallowed URL fall back to a normal upload", async () => {
    for (const hook of [
      async () => null,
      async () => {
        throw new Error("database down");
      },
      async () => ({ url: "javascript:alert(1)" }),
    ] as Uploader["beforeUpload"][]) {
      const { e, sent } = setup(hook);
      await e.uploads.insertFiles([png()]);
      await until(() => /^https:\/\/cdn\.test\//.test(String(srcs(e)[0])));
      expect(sent).toHaveLength(1);
      expect(e.uploads.list()[0]?.deduped).toBeUndefined();
    }
  });

  it("the hook receives the file, its metadata and an abort signal; `sha256Hex` is the standard key", async () => {
    let seen: { size: number; kind: string; aborted: boolean } | null = null;
    let digest = "";
    const { e } = setup(async ({ file, meta, signal }) => {
      seen = { size: file.size, kind: meta.kind, aborted: signal.aborted };
      digest = await sha256Hex(file);
      return null;
    });
    await e.uploads.insertFiles([png()]);
    await until(() => digest !== "");
    expect(seen).toEqual({ size: PNG.length, kind: "image", aborted: false });
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256Hex(new Blob(["abc"]))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
