import type { MuharrirEditor } from "@muharrir/core";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor } from "../src/index.ts";

// Virtual time: the find debounce, typing, the search's time slices (`performance.now` budgets) and every wait run on
// a clock the test advances, so a busy machine (the full suite in parallel) cannot make a wait run out.
const off: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  // Testing Library drives its waits with the fake clock when it sees `jest` (vitest's timers are the same clock).
  Reflect.set(globalThis, "jest", {
    advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms),
  });
});
afterEach(() => {
  for (const stop of off.splice(0)) stop();
  Reflect.deleteProperty(globalThis, "jest");
  vi.useRealTimers();
});
const setupUser = (): ReturnType<typeof userEvent.setup> =>
  userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const doc = (...blocks: ReturnType<typeof p>[]) => ({ type: "doc", content: blocks });
const warm = (): Promise<unknown> => import("../src/find/find-bar.tsx");

async function mount(content: ReturnType<typeof doc>) {
  const user = setupUser();
  let editor: MuharrirEditor | undefined;
  render(<Editor preset="blocks" content={content} onReady={(e) => (editor = e)} />);
  const surface = await screen.findByRole("textbox");
  await warm();
  await waitFor(() => expect(editor).toBeDefined());
  if (!editor) throw new Error("no editor");
  return { user, editor, surface };
}
async function openFind(user: ReturnType<typeof userEvent.setup>, surface: HTMLElement) {
  await act(async () => surface.focus());
  await user.keyboard("{Control>}f{/Control}");
  return screen.findByRole("search", { name: "Find" });
}
const field = (bar: HTMLElement): HTMLInputElement => within(bar).getByRole("searchbox");

describe("EC-FND-27 · Mod-f with a selection", () => {
  it("a short single-line selection prefills the field and no scope is set", async () => {
    const { user, editor, surface } = await mount(doc(p("find the needle here"), p("other")));
    editor.selection.set(10, 16); // "needle"
    const bar = await openFind(user, surface);
    await waitFor(() => expect(field(bar).value).toBe("needle"));
    expect(within(bar).queryByRole("button", { name: "In selection" })).toBeNull();
  });

  it("a multi-line selection does not prefill: it becomes an 'in selection' scope that only counts hits inside", async () => {
    const { user, editor, surface } = await mount(
      doc(p("aa outside"), p("aa one"), p("aa two"), p("aa outside again")),
    );
    const d = editor.tiptap.state.doc;
    editor.selection.set(
      d.child(0).nodeSize + 1,
      d.child(0).nodeSize + d.child(1).nodeSize + d.child(2).nodeSize - 1,
    );
    const bar = await openFind(user, surface);
    expect(field(bar).value).toBe("");
    const scope = within(bar).getByRole("button", { name: "In selection" });
    expect(scope.getAttribute("aria-pressed")).toBe("true");
    await user.type(field(bar), "aa");
    await waitFor(() => expect(editor.search.results().total).toBe(2));
    // Turning the scope off searches the whole document.
    await user.click(scope);
    await waitFor(() => expect(editor.search.results().total).toBe(4));
  });

  it("a very long single-line selection is a scope too, never a 200+ character prefill", async () => {
    const long = `${"word ".repeat(60)}end`;
    const { user, editor, surface } = await mount(doc(p(long), p("word elsewhere")));
    editor.selection.set(1, 1 + long.length);
    const bar = await openFind(user, surface);
    expect(field(bar).value).toBe("");
    expect(within(bar).getByRole("button", { name: "In selection" })).toBeTruthy();
    await user.type(field(bar), "word");
    await waitFor(() => expect(editor.search.results().total).toBe(60));
  });

  it("with no selection nothing is prefilled and the scope is the document", async () => {
    const { user, editor, surface } = await mount(doc(p("aa"), p("aa")));
    editor.selection.set(1);
    const bar = await openFind(user, surface);
    expect(field(bar).value).toBe("");
    await user.type(field(bar), "aa");
    await waitFor(() => expect(editor.search.results().total).toBe(2));
  });
});

describe("EC-FND-26 · closing the find bar", () => {
  it("Esc returns focus to the editor with the current match selected and clears the highlights", async () => {
    const { user, editor, surface } = await mount(doc(p("one needle"), p("two needle")));
    const bar = await openFind(user, surface);
    await user.type(field(bar), "needle");
    await waitFor(() => expect(editor.search.results().total).toBe(2));
    await user.keyboard("{Enter}");
    const current = editor.search.current;
    expect(current).toBeGreaterThanOrEqual(0);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("search")).toBeNull());
    expect(editor.search.query).toBeNull();
    expect(surface.querySelector(".muharrir-search-match")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(surface));
    const sel = editor.selection.get();
    expect(sel.text).toBe("needle");
  });
});

describe("EC-FND-28 · shortcut policy", () => {
  async function chord(policy: "override" | "native" | "both" | undefined, focusInside: boolean) {
    const user = setupUser();
    let editor: MuharrirEditor | undefined;
    render(
      <>
        <input aria-label="outside" />
        <Editor
          preset="blocks"
          content={doc(p("find me"))}
          onReady={(e) => (editor = e)}
          {...(policy ? { findShortcut: policy } : {})}
        />
      </>,
    );
    const surface = await screen.findByRole("textbox", { name: "Rich text editor" });
    await warm();
    await waitFor(() => expect(editor).toBeDefined());
    await act(async () =>
      focusInside ? surface.focus() : screen.getByRole("textbox", { name: "outside" }).focus(),
    );
    const prevented: boolean[] = [];
    const listen = (e: KeyboardEvent): void => {
      if (e.key === "f") prevented.push(e.defaultPrevented);
    };
    document.addEventListener("keydown", listen);
    off.push(() => document.removeEventListener("keydown", listen));
    await user.keyboard("{Control>}f{/Control}");
    return { bar: screen.queryByRole("search"), prevented: prevented[0] };
  }

  it("override (default): opens our bar and suppresses the browser's find", async () => {
    const r = await chord(undefined, true);
    expect(r.bar).not.toBeNull();
    expect(r.prevented).toBe(true);
  });
  it("native: our bar stays closed and the browser's find is left alone", async () => {
    const r = await chord("native", true);
    expect(r.bar).toBeNull();
    expect(r.prevented).toBe(false);
  });
  it("both: opens our bar and does not suppress the browser's find", async () => {
    const r = await chord("both", true);
    expect(r.bar).not.toBeNull();
    expect(r.prevented).toBe(false);
  });
  it("outside the editor the browser's find is never touched, whatever the policy", async () => {
    const r = await chord("override", false);
    expect(r.bar).toBeNull();
    expect(r.prevented).toBe(false);
  });
});

describe("EC-LOC-08 EC-OVL-11 · the find count uses the host digits and the locale grouping; option labels never mirror", () => {
  async function count(props: { locale?: string; numerals?: "latn" | "arab" }) {
    const user = setupUser();
    let editor: MuharrirEditor | undefined;
    render(
      <Editor
        preset="blocks"
        content={doc(p("x".repeat(1500)))}
        onReady={(e) => (editor = e)}
        {...props}
      />,
    );
    const surface = await screen.findByRole("textbox");
    await warm();
    await waitFor(() => expect(editor).toBeDefined());
    await act(async () => surface.focus());
    await user.keyboard("{Control>}f{/Control}");
    const bar = await screen.findByRole("search");
    await user.type(within(bar).getByRole("searchbox"), "x");
    await waitFor(() => expect(editor?.search.results().total).toBe(1500));
    await user.keyboard("{Enter}");
    return { bar, text: () => bar.querySelector(".muharrir-find-count")?.textContent ?? "" };
  }

  it("Arabic with Arabic digits reads '٢ من ١٬٥٠٠' (U+066C between thousands), never '1500 / 2'", async () => {
    const { bar, text } = await count({ locale: "ar", numerals: "arab" });
    await waitFor(() => expect(text()).toMatch(/^[١-٩] من ١٬٥٠٠$/));
    // Code-like option labels keep their own order in a right-to-left bar.
    const regex = within(bar).getByRole("button", { name: "تعبير نمطي" });
    expect(regex.querySelector("bdi")?.getAttribute("dir")).toBe("ltr");
    expect(regex.textContent).toBe(".*");
  });

  it("English reads '2 of 1,500'", async () => {
    const en = await count({});
    await waitFor(() => expect(en.text()).toMatch(/^[1-9] of 1,500$/));
  });

  it("Arabic with Western digits reads '2 من 1,500'", async () => {
    const latn = await count({ locale: "ar", numerals: "latn" });
    await waitFor(() => expect(latn.text()).toMatch(/^[1-9] من 1,500$/));
  });
});
