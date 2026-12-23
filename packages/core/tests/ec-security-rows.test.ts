// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { build, createContentEngine, createEditor, type MuharrirEditor } from "../src/index.ts";

const T = build.text;
const open: MuharrirEditor[] = [];
function mk(content?: ReturnType<typeof build.doc>): MuharrirEditor {
  const e = createEditor({ preset: "blocks", ...(content ? { content } : {}) });
  const el = document.createElement("div");
  document.body.append(el);
  e.mount(el);
  open.push(e);
  return e;
}
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("EC-SEC-06 · Markdown import with raw HTML", () => {
  const hostile = [
    "before <script>window.__pwn = 1</script> after",
    '<img src=x onerror="window.__pwn = 2">',
    '<iframe src="https://evil.example"></iframe>',
    '<a href="javascript:alert(3)" onclick="alert(4)">click</a>',
    '<div style="background:url(javascript:alert(5))">styled</div>',
    "<style>body{display:none}</style>",
  ].join("\n\n");

  it("goes through the schema: no executable markup survives in the document, the JSON or the HTML output", () => {
    const forbidden = /javascript:|onerror|onclick|<script|<iframe|<style/i;
    expect(hostile).toMatch(forbidden); // control: the pattern below is meaningful for this input
    const e = mk();
    const r = e.setContent(hostile, { contentType: "markdown" });
    expect(r.ok).toBe(true);
    const json = JSON.stringify(e.getJSON());
    // The prose around the tags was imported (this is not a test that passes on an empty document).
    expect(e.getText()).toContain("after");
    expect(e.getText()).toContain("click");
    expect(json).not.toMatch(forbidden);
    // Every node is one the schema knows (the engine would throw otherwise).
    const engine = createContentEngine({ preset: "blocks" });
    expect(() => engine.node(e.getJSON()).check()).not.toThrow();
    const html = e.getHTML();
    expect(html).not.toMatch(/<script|<iframe|<style|\son\w+\s*=|javascript:/i);
    // And nothing was executed or attached to the DOM as markup.
    expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined(); // as-ok: probe
    expect(e.tiptap.view.dom.querySelector("script, iframe, style")).toBeNull();
  });
});

describe("EC-SEC-12 · tab-nabbing and target injection", () => {
  const run = (text: string, href: string, extra: Record<string, unknown>) => ({
    type: "text",
    text,
    marks: [{ type: "link", attrs: { href, ...extra } }],
  });
  const linked = (extra: Record<string, unknown>) =>
    build.doc(
      build.p(run("x", "https://example.com/", extra), run(" y", "https://example.org/", extra)),
    );

  for (const target of ["_top", "_parent", "_self", "evil-frame", '_blank" onclick="1']) {
    it(`a stored target ${JSON.stringify(target)} never reaches the output: only _blank, always with noopener noreferrer`, () => {
      const e = mk(linked({ target, rel: "opener" }));
      const anchors = e.getHTML().match(/<a [^>]*>/g) ?? [];
      expect(anchors).toHaveLength(2);
      for (const a of anchors) {
        expect(a).toMatch(/rel="[^"]*noopener noreferrer/);
        expect(a).not.toMatch(/rel="[^"]*\bopener\b(?! )/); // the stored "opener" was not trusted
        const t = a.match(/target="([^"]*)"/);
        if (t) expect(t[1]).toBe("_blank");
        expect(a).not.toMatch(/onclick/i);
      }
    });
  }
});

describe("EC-SEC-10 · telemetry and PII", () => {
  const secret = "ZX-SECRET-PAYLOAD-9137";

  it("the library makes no network call of its own while editing, saving and exporting", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("network is off")));
    vi.stubGlobal("fetch", fetchSpy);
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    const xhrOpen = vi.spyOn(XMLHttpRequest.prototype, "open");
    const ws = vi.fn();
    vi.stubGlobal("WebSocket", ws);
    await fetch("control").catch(() => undefined); // the stub is really in effect...
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockClear(); // ...and everything after this line is the library's own doing

    const e = mk(build.doc(build.p(T("start"))));
    e.selection.set(1);
    e.tiptap.commands.insertContent(secret);
    e.getJSON();
    e.getHTML();
    e.getMarkdown();
    e.getText();
    e.stats();
    e.diagnostics.metrics();
    e.diagnostics.diagnose();
    await e.flush();
    e.destroy();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    expect(xhrOpen).not.toHaveBeenCalled();
    expect(ws).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("the flight recorder and metrics carry no document text unless includeContent is asked for", () => {
    const e = mk(build.doc(build.p(T("start"))));
    e.selection.set(1);
    e.tiptap.commands.insertContent(secret);
    expect(e.getText()).toContain(secret);
    expect(JSON.stringify(e.diagnostics.exportLog())).not.toContain(secret);
    expect(JSON.stringify(e.diagnostics.metrics())).not.toContain(secret);
    expect(JSON.stringify(e.diagnostics.diagnose())).not.toContain(secret);
    const log = e.diagnostics.exportLog({ includeContent: true });
    expect(log.includesContent).toBe(true);
  });
});
