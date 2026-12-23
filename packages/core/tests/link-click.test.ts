// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  build,
  createEditor,
  type JSONObject,
  type LinkClick,
  type MuharrirEditor,
} from "../src/index.ts";

const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
function mk(options: Record<string, unknown> = {}, href = "https://example.com/x"): MuharrirEditor {
  const el = document.createElement("div");
  document.body.append(el);
  const doc: JSONObject = build.doc(
    build.p(build.text("go "), build.text("here", build.mark("link", { href, title: "T" }))),
  );
  const e = createEditor({ preset: "blocks", content: doc, ...options });
  e.mount(el);
  open.push(e);
  return e;
}
const anchor = (e: MuharrirEditor): Element => {
  const a = e.tiptap.view.dom.querySelector("a[href]");
  if (!a) throw new Error("no link");
  return a;
};
function click(a: Element, init: MouseEventInit = {}, type = "click"): MouseEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  a.dispatchEvent(ev);
  return ev;
}

describe("EC-LNK-05 · clicking links in edit and read-only mode", () => {
  it("a plain click while editing opens nothing; Ctrl/Cmd-click and middle click open a new tab", () => {
    const e = mk();
    const win = vi.spyOn(window, "open").mockReturnValue(null);
    const plain = click(anchor(e));
    expect(win).not.toHaveBeenCalled();
    expect(plain.defaultPrevented).toBe(false);
    const ctrl = click(anchor(e), { ctrlKey: true });
    expect(win).toHaveBeenLastCalledWith("https://example.com/x", "_blank", "noopener,noreferrer");
    expect(ctrl.defaultPrevented).toBe(true);
    click(anchor(e), { metaKey: true });
    click(anchor(e), { button: 1 }, "auxclick");
    expect(win).toHaveBeenCalledTimes(3);
  });

  it("onLinkClick sees the click and can take it over (SPA routing), in both modes", () => {
    const seen: LinkClick[] = [];
    const e = mk({
      features: {
        link: {
          onLinkClick: (info: LinkClick) => {
            seen.push(info);
            return true;
          },
        },
      },
    });
    const win = vi.spyOn(window, "open").mockReturnValue(null);
    click(anchor(e)); // plain click while editing: not a navigation
    expect(seen).toHaveLength(0);
    const ev = click(anchor(e), { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(true);
    expect(win).not.toHaveBeenCalled();
    expect(seen[0]).toMatchObject({
      href: "https://example.com/x",
      title: "T",
      editable: true,
      modifier: true,
    });
    e.setMode("readOnly");
    const ro = click(anchor(e));
    expect(ro.defaultPrevented).toBe(true);
    expect(seen[1]).toMatchObject({ editable: false, modifier: false });
  });

  it("read-only without a handler leaves the browser's own navigation alone; scripts never reach the handler", () => {
    const onLinkClick = vi.fn(() => true);
    const e = mk({ mode: "readOnly", features: { link: { onLinkClick } } });
    const win = vi.spyOn(window, "open").mockReturnValue(null);
    const mkPlain = mk({ mode: "readOnly" });
    const ev = click(anchor(mkPlain));
    expect(ev.defaultPrevented).toBe(false);
    expect(win).not.toHaveBeenCalled();
    click(anchor(e));
    expect(onLinkClick).toHaveBeenCalledTimes(1);
    // a hostile href never survives the load pipeline, so there is no anchor to click
    const bad = mk({}, "javascript:alert(1)");
    expect(bad.tiptap.view.dom.querySelector("a[href^='javascript']")).toBeNull();
  });
});

describe("EC-LNK-09 · internal #block-id links and relative hrefs", () => {
  const warm = (): Promise<unknown> => import("../src/features/link/internal.ts");
  function twoBlocks(href: string, extra: Record<string, unknown> = {}): MuharrirEditor {
    const el = document.createElement("div");
    document.body.append(el);
    const e = createEditor({
      preset: "blocks",
      content: build.doc(
        build.p(build.text("jump", build.mark("link", { href, title: null }))),
        build.node(
          "toggle",
          { open: false, id: "togtogtogtog" },
          build.node("toggleSummary", {}, build.text("title")),
          build.node(
            "toggleContent",
            {},
            build.node("paragraph", { id: "deepdeepdeep" }, build.text("hidden")),
          ),
        ),
        build.node("paragraph", { id: "farfarfarfar" }, build.text("far away")),
      ),
      ...extra,
    });
    e.mount(el);
    open.push(e);
    return e;
  }
  it("scrolls to the block, opens closed toggles around it, moves the caret and flashes it once", async () => {
    await warm();
    const e = twoBlocks("#deepdeepdeep");
    const win = vi.spyOn(window, "open").mockReturnValue(null);
    const ev = click(anchor(e), { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(win).not.toHaveBeenCalled();
    expect(
      e.tiptap.view.dom.querySelector(".muharrir-toggle[data-open], [data-open]"),
    ).not.toBeNull();
    expect(e.tiptap.state.selection.$from.parent.attrs["id"]).toBe("deepdeepdeep");
    expect(e.tiptap.view.dom.querySelector("[data-flash]")?.getAttribute("data-id")).toBe(
      "deepdeepdeep",
    );
    e.commands.undo(); // navigating is not an undo step
    expect(e.tiptap.state.selection.$from.parent.attrs["id"]).toBe("deepdeepdeep");
  });
  it("an unknown id does nothing (no throw, no navigation)", async () => {
    await warm();
    const e = twoBlocks("#nope");
    const win = vi.spyOn(window, "open").mockReturnValue(null);
    click(anchor(e), { ctrlKey: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(win).not.toHaveBeenCalled();
    expect(e.tiptap.state.selection.$from.parent.attrs["id"]).not.toBe("nope");
  });
  it("resolveHref maps relative links at click time and never sees #ids or absolute URLs", () => {
    const resolveHref = vi.fn((h: string) => `https://app.test${h.startsWith("/") ? "" : "/"}${h}`);
    const seen: string[] = [];
    const rel = twoBlocks("/docs/a", {
      features: {
        link: {
          resolveHref,
          onLinkClick: (i: LinkClick) => {
            seen.push(i.href);
            return true;
          },
        },
      },
    });
    click(anchor(rel), { ctrlKey: true });
    expect(seen).toEqual(["https://app.test/docs/a"]);
    expect(JSON.stringify(rel.getJSON())).toContain('"href":"/docs/a"'); // stored value untouched
    const abs = twoBlocks("https://example.com/x", { features: { link: { resolveHref } } });
    vi.spyOn(window, "open").mockReturnValue(null);
    click(anchor(abs), { ctrlKey: true });
    expect(resolveHref).toHaveBeenCalledTimes(1);
  });
});
