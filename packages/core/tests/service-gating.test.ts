// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  agentService,
  build,
  createEditor as createFull,
  memoryKeyValue as createMemoryStore,
  journalService,
  type KeyValueStore,
  searchService,
  sortService,
} from "../src/index.ts";
import { createEditor as createLean } from "../src/lean.ts";
import { comment, mini } from "../src/profiles.ts";

describe("EC-PKG-09 · engine services belong to the features that need them", () => {
  it("a profile without media/embeds/comments gets inert services (harmless answers, no code)", async () => {
    const e = createLean({ ...mini });
    expect(e.uploads.enabled).toBe(false);
    expect(e.uploads.list()).toEqual([]);
    expect(e.uploads.pending()).toBe(0);
    expect(e.uploads.retry("x")).toBe(false);
    await expect(e.uploads.insertFiles([])).resolves.toEqual({ inserted: [], rejected: [] });
    expect(e.embeds.canEmbed("https://youtu.be/x")).toBe(false);
    expect(e.embeds.canBookmark).toBe(false);
    expect(e.comments.enabled).toBe(false);
    expect(e.comments.canComment()).toBe(false);
    expect(e.comments.threadsAt()).toEqual([]);
    const created = await e.comments.create({ type: "doc" } as never);
    expect(created.ok).toBe(false);
    e.destroy();
  });

  it("a comment-profile editor still works for text (the inert services do not get in the way)", () => {
    const e = createLean({
      ...comment,
      content: { type: "doc", content: [{ type: "paragraph" }] },
    });
    e.commands.insertText("hi");
    expect(e.getText()).toBe("hi");
    e.destroy();
  });

  it("the full editor has the real services: uploads (with an uploader), embeds, comments", () => {
    const e = createFull({
      preset: "blocks",
      uploader: { upload: async () => ({ url: "https://x/y.png" }) } as never,
    });
    expect(e.uploads.enabled).toBe(true);
    expect(e.comments.enabled).toBe(true);
    expect(e.embeds.canBookmark).toBe(true); // the bookmark feature is on: the real service answers
    e.destroy();
  });

  it("several media features build one upload plugin (no duplicate plugin keys)", () => {
    const e = createFull({
      preset: "blocks",
      features: { image: true, video: true, audio: true, file: true },
    });
    const keys = e.tiptap.state.plugins.map((p) => (p as unknown as { key: string }).key);
    expect(new Set(keys).size).toBe(keys.length);
    e.destroy();
  });
});

describe("EC-PKG-10 · journal, agent, search and sorting are services the host installs (full entries install all)", () => {
  const content = build.doc(build.p(build.text("pear")), build.p(build.text("apple")));
  const memory = (): { store: KeyValueStore; docId: string } => ({
    store: createMemoryStore(),
    docId: "d",
  });

  it("a lean editor has inert search / agent / sorting: honest 'not available' answers", () => {
    const e = createLean({ ...comment, content });
    expect(e.search.available).toBe(false);
    e.search.setQuery({ term: "pear" });
    expect(e.search.results().total).toBe(0);
    expect(e.search.replaceAll()).toMatchObject({ replaced: 0 });
    const report = e.agent.applyOperations([]);
    expect(report.committed).toBe(false);
    expect(report.errors[0]?.code).toBe("E_UNSUPPORTED");
    expect(() => e.agent.manifest()).toThrow(/services/);
    expect(e.blocks.sort("doc")).toBe(false);
    expect(e.blocks.sortReport("doc")).toBeNull();
    expect(e.recovery.pending).toBeNull();
    e.destroy();
  });

  it("each service can be installed on a lean editor", () => {
    const e = createLean({
      ...comment,
      content,
      services: { search: searchService, agent: agentService, sort: sortService },
    });
    expect(e.search.available).toBe(true);
    e.search.setQuery({ term: "pear" });
    expect(e.search.results().total).toBe(1);
    expect(() => e.agent.manifest()).not.toThrow();
    expect(e.blocks.sort("doc")).toBe(true);
    expect(e.getText().replace(/\n+/g, " ")).toBe("apple pear");
    e.destroy();
  });

  it("configuring a journal without the journal service fails at construction, with a hint", () => {
    expect(() => createLean({ ...comment, journal: memory() })).toThrowError(
      expect.objectContaining({
        code: "E_FEATURE",
        message: expect.stringContaining("journalService"),
      }),
    );
    const e = createLean({ ...comment, journal: memory(), services: { journal: journalService } });
    expect(e.recovery.degraded).toBe(false);
    e.destroy();
  });

  it("the full entry installs every service", () => {
    const e = createFull({ preset: "blocks", content, journal: memory() });
    expect(e.search.available).toBe(true);
    expect(() => e.agent.manifest()).not.toThrow();
    expect(e.blocks.sort("doc")).toBe(true);
    e.destroy();
  });
});
