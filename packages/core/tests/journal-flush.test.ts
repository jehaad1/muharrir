// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { build, createEditor, createJournal, memoryKeyValue } from "../src/index.ts";

describe("EC-STO-20 · destroying an editor (documentKey change, unmount) flushes its last edits under its own keys", () => {
  it("the last seconds of typing survive destroy(); another document's keys are never touched", async () => {
    const store = memoryKeyValue();
    const a = createEditor({
      preset: "blocks",
      content: build.doc(build.p(build.text("saved"))),
      journal: { store, docId: "A", intervalMs: 60_000, minSnapshotMs: 60_000 },
    });
    a.selection.set(3);
    a.commands.insertText("EDITED");
    a.destroy(); // the debounce timer (60 s) had not fired
    await new Promise((r) => setTimeout(r, 30));
    const recovered = await createJournal({ store, docId: "A" }).latest();
    expect(JSON.stringify(recovered?.json)).toContain("saEDITEDved");
    // a second editor for ANOTHER document never reads or writes document A's journal
    const b = createEditor({
      preset: "blocks",
      content: build.doc(build.p(build.text("other"))),
      journal: { store, docId: "B", intervalMs: 5, minSnapshotMs: 5 },
    });
    b.selection.set(2);
    b.commands.insertText("!");
    await new Promise((r) => setTimeout(r, 60));
    b.destroy();
    expect(await createJournal({ store, docId: "A" }).latest()).toMatchObject({
      seq: recovered?.seq,
    });
    expect(JSON.stringify((await createJournal({ store, docId: "B" }).latest())?.json)).toContain(
      "o!ther",
    );
  });

  it("a pristine editor (never edited) writes nothing on destroy", async () => {
    const store = memoryKeyValue();
    const e = createEditor({
      preset: "blocks",
      content: build.doc(build.p(build.text("untouched"))),
      journal: { store, docId: "P" },
    });
    e.destroy();
    await new Promise((r) => setTimeout(r, 20));
    expect(await store.list?.("")).toEqual([]);
  });
});
