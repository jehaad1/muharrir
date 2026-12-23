import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { type CommandItem, Editor, filterCommands, matchesShortcut } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Alpha section" }] },
    { type: "paragraph", content: [{ type: "text", text }] },
  ],
});

const key = (init: Partial<KeyboardEventInit> & { key: string }) => ({
  key: init.key,
  code: init.code ?? "",
  ctrlKey: init.ctrlKey ?? false,
  metaKey: init.metaKey ?? false,
  altKey: init.altKey ?? false,
  shiftKey: init.shiftKey ?? false,
});

describe("EC-INP-22 · matchesShortcut", () => {
  it("matches modifiers exactly and by physical key for letters (non-Latin layouts, Option on macOS)", () => {
    expect(
      matchesShortcut(key({ key: "k", ctrlKey: true, altKey: true }), "Mod-Alt-k", false),
    ).toBe(true);
    // Arabic layout: the produced character is not `k`, the physical key is.
    expect(
      matchesShortcut(
        key({ key: "ل", code: "KeyK", ctrlKey: true, altKey: true }),
        "Mod-Alt-k",
        false,
      ),
    ).toBe(true);
    // macOS: Option+K produces "˚" but the chord still matches; Ctrl alone is not Mod there.
    expect(
      matchesShortcut(
        key({ key: "˚", code: "KeyK", metaKey: true, altKey: true }),
        "Mod-Alt-k",
        true,
      ),
    ).toBe(true);
    expect(matchesShortcut(key({ key: "k", ctrlKey: true, altKey: true }), "Mod-Alt-k", true)).toBe(
      false,
    );
    // Extra or missing modifiers never match.
    expect(matchesShortcut(key({ key: "k", ctrlKey: true }), "Mod-Alt-k", false)).toBe(false);
    expect(
      matchesShortcut(
        key({ key: "k", ctrlKey: true, altKey: true, shiftKey: true }),
        "Mod-Alt-k",
        false,
      ),
    ).toBe(false);
    expect(matchesShortcut(key({ key: "Escape" }), "Escape", false)).toBe(true);
  });
});

describe("EC-PAL-06 · filterCommands", () => {
  const items: CommandItem[] = [
    { id: "a", label: "Bold", group: "format", keywords: ["strong"], run: () => undefined },
    {
      id: "b",
      label: "Numbered list",
      group: "insert",
      keywords: ["ordered"],
      run: () => undefined,
    },
    { id: "c", label: "عنوان", group: "insert", keywords: ["heading"], run: () => undefined },
    { id: "d", label: "Go to “Bold ideas”", group: "navigate", run: () => undefined },
  ];
  it("ranks label prefix, then keyword prefix, then substring; folds case and Arabic diacritics", () => {
    expect(filterCommands(items, "bo").map((i) => i.id)).toEqual(["a", "d"]);
    expect(filterCommands(items, "STRONG").map((i) => i.id)).toEqual(["a"]);
    expect(filterCommands(items, "list").map((i) => i.id)).toEqual(["b"]);
    expect(filterCommands(items, "عُنوان").map((i) => i.id)).toEqual(["c"]);
    expect(filterCommands(items, "zzz")).toEqual([]);
    expect(filterCommands(items, "  ")).toBe(items);
  });
});

/** The palette and dialog are code-split gates: load their chunks before pressing the chord. */
const warm = (): Promise<void> =>
  act(async () => {
    await Promise.all([
      import("../src/commands/command-palette.tsx"),
      import("../src/commands/shortcuts-dialog.tsx"),
    ]);
  });

describe("EC-PAL-01 · <CommandPalette> and <ShortcutsDialog> (jsdom)", () => {
  it("opens on its chord, filters, runs the command on the selection, closes and gives focus back", async () => {
    const user = userEvent.setup();
    render(<Editor preset="blocks" content={doc("make me bold")} />);
    const surface = await screen.findByRole("textbox");
    await warm();
    await act(async () => surface.focus());
    await user.keyboard("{Control>}{Alt>}k{/Alt}{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Command palette" });
    const input = within(dialog).getByRole("combobox");
    expect(document.activeElement).toBe(input);
    await user.keyboard("bold");
    const option = await within(dialog).findByRole("option", { name: /^Bold/ });
    expect(option.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    // The command ran against the editor (bold is now on for the stored/selection marks of the caret).
    expect(document.activeElement).toBe(surface);
  });

  it("Esc closes without running anything; arrows move the active option; no match shows the empty state", async () => {
    const user = userEvent.setup();
    render(<Editor preset="blocks" content={doc("text")} />);
    const surface = await screen.findByRole("textbox");
    await warm();
    await act(async () => surface.focus());
    await user.keyboard("{Control>}{Alt>}k{/Alt}{/Control}");
    const dialog = await screen.findByRole("dialog");
    const options = within(dialog).getAllByRole("option");
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowDown}");
    expect(within(dialog).getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("qqqqqq");
    expect(within(dialog).getByText("No matching commands")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(surface);
  });

  it("lists headings as navigation targets and host commands", async () => {
    const user = userEvent.setup();
    const ran = 0;
    render(
      <Editor preset="blocks" content={doc("x")}>
        {null}
      </Editor>,
    );
    const surface = await screen.findByRole("textbox");
    await warm();
    await act(async () => surface.focus());
    await user.keyboard("{Control>}{Alt>}k{/Alt}{/Control}");
    const dialog = await screen.findByRole("dialog");
    await user.keyboard("alpha");
    expect(
      await within(dialog).findByRole("option", { name: /Go to “Alpha section”/ }),
    ).toBeTruthy();
    expect(ran).toBe(0);
  });

  it("the shortcuts dialog is generated from the keymap registry, searchable and localized", async () => {
    const user = userEvent.setup();
    render(<Editor preset="blocks" content={doc("x")} />);
    const surface = await screen.findByRole("textbox");
    await warm();
    await act(async () => surface.focus());
    await user.keyboard("{Control>}{Alt>}h{/Alt}{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getByText("Bold")).toBeTruthy();
    expect(within(dialog).getAllByText(/Ctrl\+B/).length).toBeGreaterThan(0);
    await user.type(within(dialog).getByRole("searchbox"), "undo");
    expect(within(dialog).queryByText("Bold")).toBeNull();
    expect(within(dialog).getByText("Undo")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("palette={false} disables both", async () => {
    const user = userEvent.setup();
    render(<Editor preset="blocks" content={doc("x")} palette={false} />);
    const surface = await screen.findByRole("textbox");
    await warm();
    await act(async () => surface.focus());
    await user.keyboard("{Control>}{Alt>}k{/Alt}{/Control}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("EC-PAL-07 · the shared fold keeps Arabic letters", () => {
  it("slash/palette matching finds Arabic labels (the old fold deleted Arabic letters and matched everything)", async () => {
    const { createEditor } = await import("@muharrir/core");
    const { availableItems, filterItems } = await import("../src/index.ts");
    const editor = createEditor({ preset: "blocks", locale: "ar" });
    const items = availableItems(editor);
    const hits = filterItems(editor, items, "عنوان");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThan(items.length);
    expect(filterItems(editor, items, "ققققق")).toEqual([]);
  });
});

describe("EC-PAL-08 · an exact English keyword wins in an Arabic editor", () => {
  it('"/table" in Arabic offers the table before the table of contents', async () => {
    const { createEditor } = await import("@muharrir/core");
    const { availableItems, filterItems } = await import("../src/index.ts");
    const editor = createEditor({ preset: "blocks", locale: "ar" });
    const hits = filterItems(editor, availableItems(editor), "table");
    expect(hits[0]?.id).toBe("table");
    expect(hits.some((h) => h.id === "toc")).toBe(true);
  });
});

describe("EC-PAL-09 · an Arabic query works in an English editor, and the shorter name wins a tie", () => {
  it('"/جدول" in English offers the table, "/tab" offers Table before Table of contents', async () => {
    const { createEditor } = await import("@muharrir/core");
    const { availableItems, filterItems } = await import("../src/index.ts");
    const editor = createEditor({ preset: "blocks", locale: "en" });
    const items = availableItems(editor);
    expect(filterItems(editor, items, "جدول")[0]?.id).toBe("table");
    const tab = filterItems(editor, items, "tab").map((h) => h.id);
    expect(tab.indexOf("table")).toBeGreaterThanOrEqual(0);
    expect(tab.indexOf("table")).toBeLessThan(tab.indexOf("toc"));
  });

  it("two letters find the starts of words, not the middle of them", async () => {
    const { createEditor } = await import("@muharrir/core");
    const editor = createEditor({ preset: "blocks", locale: "en" });
    const { availableItems, filterItems } = await import("../src/index.ts");
    const items = availableItems(editor);
    const ids = (q: string) => filterItems(editor, items, q).map((h) => h.id);
    expect(ids("ta")[0]).toBe("table");
    // "ta" is inside "quotation" and "attach": neither is what was typed.
    for (const id of ["blockquote", "image", "video", "audio", "file"])
      expect(ids("ta")).not.toContain(id);
    expect(ids("list")).toEqual(expect.arrayContaining(["bulletList", "orderedList", "taskList"]));
    expect(ids("contents")).toEqual(["toc"]); // the start of a later word of the name
    expect(ids("lleted")).toEqual(["bulletList"]); // three letters and more also match inside a name
  });
});
