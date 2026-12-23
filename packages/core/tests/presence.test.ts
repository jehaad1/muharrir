// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  createStore,
  type MuharrirEditor,
  type PresenceAdapter,
  type PresenceUser,
  resolveStablePoint,
  type StableRange,
  type SyncAdapter,
  stableSelection,
} from "../src/index.ts";

const T = build.text;
const engine = createContentEngine({ preset: "blocks" });
const seed = engine.load(build.doc(build.p(T("hello world")), build.p(T("second paragraph")))).json;
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

function fake(): {
  sync: SyncAdapter;
  users: ReturnType<typeof createStore<readonly PresenceUser[]>>;
  sent: unknown[];
} {
  const users = createStore<readonly PresenceUser[]>([]);
  const sent: unknown[] = [];
  const presence: PresenceAdapter = {
    users,
    setLocal: (s) => void sent.push(s),
  };
  const sync: SyncAdapter = {
    kind: "custom",
    capabilities: {
      remoteCarets: "approximate",
      offline: false,
      serverTransforms: false,
      undo: "pm",
    },
    extensions: () => [],
    status: createStore("synced"),
    pending: createStore(0),
    presence,
    flush: () => Promise.resolve(),
    destroy: () => undefined,
  };
  return { sync, users, sent };
}
function make(sync: SyncAdapter): MuharrirEditor {
  const e = createEditor({ preset: "blocks", content: seed, sync });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  return e;
}
const blockId = (e: MuharrirEditor, i: number): string =>
  String(e.tiptap.state.doc.child(i).attrs["id"]);
const range = (id: string, a: number, b: number): StableRange => ({
  start: { blockId: id, offset: a },
  end: { blockId: id, offset: b },
});
const user = (
  id: string,
  selection: StableRange | null,
  extra: Partial<PresenceUser> = {},
): PresenceUser => ({
  id,
  name: id.toUpperCase(),
  color: "#1971c2",
  selection,
  ...extra,
});

describe("presence layer", () => {
  it("EC-SYN-PRES-02 draws remote selections and carets from stable ranges", () => {
    const { sync, users } = fake();
    const e = make(sync);
    users.set([user("ada", range(blockId(e, 0), 0, 5)), user("bob", range(blockId(e, 1), 3, 3))]);
    const dom = e.tiptap.view.dom;
    expect(dom.querySelectorAll(".muharrir-presence-selection")).toHaveLength(1);
    expect(dom.querySelector(".muharrir-presence-selection")?.textContent).toBe("hello");
    const carets = [...dom.querySelectorAll(".muharrir-presence-caret")];
    expect(carets.map((c) => c.getAttribute("data-user"))).toEqual(["ada", "bob"]);
    expect(carets[0]?.querySelector(".muharrir-presence-label")?.textContent).toBe("ADA");
    expect(carets[0]?.getAttribute("aria-hidden")).toBe("true");
    expect((carets[0] as HTMLElement).style.getPropertyValue("--muharrir-presence-color")).toBe(
      "#1971c2",
    );
  });

  it("carets follow edits (mapped through transactions) instead of jumping", () => {
    const { sync, users } = fake();
    const e = make(sync);
    users.set([user("ada", range(blockId(e, 0), 6, 11))]);
    expect(e.tiptap.view.dom.querySelector(".muharrir-presence-selection")?.textContent).toBe(
      "world",
    );
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("AAAA ", 1));
    expect(e.tiptap.view.dom.querySelector(".muharrir-presence-selection")?.textContent).toBe(
      "world",
    );
  });

  it("a user whose block is gone, a hostile color and a hostile name are harmless", () => {
    const { sync, users } = fake();
    const e = make(sync);
    users.set([
      user("ghost", range("nope", 0, 3)),
      user("evil", range(blockId(e, 0), 0, 2), {
        name: '<img src=x onerror="alert(1)">',
        color: "red;background:url(x)",
      }),
    ]);
    const dom = e.tiptap.view.dom;
    expect(dom.querySelector(".muharrir-presence-caret[data-user='ghost']")).toBeNull();
    expect(dom.querySelector("img")).toBeNull();
    expect(dom.querySelector(".muharrir-presence-label")?.textContent).toContain("<img");
    expect(
      (dom.querySelector(".muharrir-presence-caret") as HTMLElement).style.getPropertyValue(
        "--muharrir-presence-color",
      ),
    ).toBe("");
  });

  it("focused block gets a data-presence marker; typing flag is mirrored", () => {
    const { sync, users } = fake();
    const e = make(sync);
    users.set([user("ada", null, { focusedBlock: blockId(e, 1), typing: true })]);
    expect(e.tiptap.view.dom.querySelector("[data-presence='ada']")?.textContent).toContain(
      "second",
    );
    users.set([user("ada", range(blockId(e, 0), 1, 1), { typing: true })]);
    expect(
      e.tiptap.view.dom.querySelector(".muharrir-presence-caret")?.hasAttribute("data-typing"),
    ).toBe(true);
  });

  it("EC-SYN-08 nothing is drawn in the local block while an IME composition runs", () => {
    const { sync, users } = fake();
    const e = make(sync);
    e.selection.set(3);
    users.set([user("ada", range(blockId(e, 0), 6, 11)), user("bob", range(blockId(e, 1), 1, 1))]);
    const view = e.tiptap.view;
    expect(view.dom.querySelectorAll(".muharrir-presence-caret")).toHaveLength(2);
    Object.defineProperty(view, "composing", { value: true, configurable: true });
    view.dispatch(e.tiptap.state.tr.setMeta("noop", 1)); // redraw
    const left = [...view.dom.querySelectorAll(".muharrir-presence-caret")].map((c) =>
      c.getAttribute("data-user"),
    );
    expect(left).toEqual(["bob"]); // only the block with the local caret is suppressed
  });

  it("stable points survive edits elsewhere and clamp into their block", () => {
    const { sync } = fake();
    const e = make(sync);
    const id = blockId(e, 1);
    e.selection.set(e.tiptap.state.doc.child(0).nodeSize + 4);
    const sel = stableSelection(e.tiptap.state);
    expect(sel?.start).toEqual({ blockId: id, offset: 3 });
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("XX", 1));
    const pos = resolveStablePoint(e.tiptap.state.doc, { blockId: id, offset: 3 });
    expect(e.tiptap.state.doc.textBetween(pos ?? 0, (pos ?? 0) + 3)).toBe("ond");
    const far = resolveStablePoint(e.tiptap.state.doc, { blockId: id, offset: 9999 }) ?? 0;
    expect(e.tiptap.state.doc.textBetween(far - 3, far)).toBe("aph");
    expect(resolveStablePoint(e.tiptap.state.doc, { blockId: "missing", offset: 0 })).toBeNull();
  });

  it("publishes the local selection (throttled), typing, and clears everything on destroy", async () => {
    const { sync, sent } = fake();
    const e = make(sync);
    e.focus();
    sent.length = 0;
    e.selection.set(3);
    e.selection.set(4);
    e.selection.set(5);
    await new Promise((r) => setTimeout(r, 160));
    const withSel = sent.filter((s) => (s as { selection: unknown }).selection !== null);
    expect(withSel.length).toBeGreaterThanOrEqual(1);
    expect(withSel.length).toBeLessThanOrEqual(2); // throttled: not one message per call
    const last = withSel.at(-1) as { selection: StableRange; focusedBlock: string };
    expect(last.selection.end.offset).toBe(4); // pos 5 = offset 4 in the first paragraph
    expect(last.focusedBlock).toBe(blockId(e, 0));
    e.destroy();
    expect(sent.at(-1)).toEqual({ selection: null, typing: false, focusedBlock: null });
  });

  it("an edit that came from someone else does not say that this person is typing; their own does", async () => {
    const { sync, sent } = fake();
    const e = make(sync);
    e.focus();
    const typing = (): boolean => sent.some((s) => (s as { typing: boolean }).typing);
    const { tr } = e.tiptap.state;
    e.tiptap.view.dispatch(tr.insertText("theirs ", 1).setMeta("muharrir:remote", true));
    await new Promise((r) => setTimeout(r, 160));
    expect(e.getText()).toContain("theirs hello");
    expect(typing()).toBe(false);
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("mine ", 1));
    await new Promise((r) => setTimeout(r, 160));
    expect(typing()).toBe(true);
  });

  it("typing ends by itself after a pause, with the caret where it was", async () => {
    const { sync, sent } = fake();
    const e = make(sync);
    e.focus();
    e.tiptap.view.dispatch(e.tiptap.state.tr.insertText("mine ", 1));
    const last = (): unknown => (sent.at(-1) as { typing: boolean } | undefined)?.typing;
    await expect.poll(last).toBe(true);
    await expect.poll(last, { timeout: 4000 }).toBe(false);
  });
});
