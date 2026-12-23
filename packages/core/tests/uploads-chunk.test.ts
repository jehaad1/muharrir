// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { build, createEditor, type NoticeEvent, type Uploader } from "../src/index.ts";

/** The code that takes a file is a chunk of its own: offline, or after a new deployment, it may not load. */
vi.mock("../src/uploads/intake.ts", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

it("EC-MED-09 a file that cannot be taken because its code does not load is named in a message, and the document is untouched", async () => {
  const uploader: Uploader = {
    sign: async () => ({ url: "https://up.test/x", publicUrl: "https://cdn.test/x" }),
  };
  const e = createEditor({
    preset: "blocks",
    content: build.doc(build.p(build.text("a"))),
    uploader,
  });
  e.mount(document.createElement("div"));
  const notices: NoticeEvent[] = [];
  e.on("notice", (n) => notices.push(n));
  const before = JSON.stringify(e.getJSON());
  const files = [new File(["1"], "one.png"), new File(["2"], "two.pdf")];
  expect(await e.uploads.insertFiles(files)).toEqual({ inserted: [], rejected: [] });
  expect(notices.map((n) => n.code)).toEqual(["upload.failed", "upload.failed"]);
  expect(notices[0]?.message).toContain("one.png");
  expect(notices[1]?.message).toContain("two.pdf");
  expect(JSON.stringify(e.getJSON())).toBe(before);
  e.destroy();
});
