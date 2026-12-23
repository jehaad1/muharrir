import { LOCALES, type MuharrirEditor } from "@muharrir/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  availableItems,
  buildCommands,
  Editor,
  groupItems,
  useEditor,
  useEditorContext,
} from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

let container: HTMLElement;

/** Opens the block menu of the first block, as the grip does. */
function OpenMenu(): React.JSX.Element {
  const { editor, openBlockMenu } = useEditorContext();
  return (
    <button type="button" onClick={() => openBlockMenu(editor.blocks.list()[0]?.id ?? "")}>
      Open menu
    </button>
  );
}

/** Render `<Editor>` and hand back the instance. */
async function mount(props: Partial<React.ComponentProps<typeof Editor>>): Promise<MuharrirEditor> {
  let editor: MuharrirEditor | undefined;
  ({ container } = render(
    <Editor preset="blocks" content={doc("hello")} {...props} onReady={(e) => (editor = e)} />,
  ));
  await screen.findByRole("textbox");
  await waitFor(() => expect(editor).toBeDefined());
  if (!editor) throw new Error("no editor");
  return editor;
}

describe("customizing <Editor>", () => {
  it("ui.slash adds, removes and reorders rows, in the palette too", async () => {
    const run = vi.fn(() => true);
    const editor = await mount({});
    const slash = {
      add: [{ id: "sign", title: "Signature", group: "text" as const, run }],
      remove: ["divider"],
      order: ["lists"] as const,
    };
    const items = availableItems(editor, slash);
    expect(items.map((i) => i.id)).toContain("sign");
    expect(items.map((i) => i.id)).not.toContain("divider");
    expect(availableItems(editor).map((i) => i.id)).toContain("divider");
    expect(groupItems(items, slash.order)[0]?.group).toBe("lists");
    expect(groupItems(items)[0]?.group).toBe("text");
    const commands = buildCommands(editor, { openFind: vi.fn(), openLink: vi.fn(), slash });
    commands.find((c) => c.label === "Signature")?.run(editor);
    expect(run).toHaveBeenCalledOnce();
    expect(commands.some((c) => c.id === "insert:divider")).toBe(false);
  });

  it("a row that needs a feature is offered only while the feature is on", async () => {
    const editor = await mount({});
    const add = [{ id: "x", title: "X", feature: "nothing-like-it", run: () => true }];
    expect(availableItems(editor, { add }).some((i) => i.id === "x")).toBe(false);
  });

  it("a toolbar takes the host's own buttons among the built-in ones", async () => {
    const run = vi.fn(() => true);
    await mount({
      toolbar: [
        "bold",
        "|",
        { id: "sign", label: "Signature", glyph: <b data-testid="glyph">S</b>, run },
        { id: "off", label: "Not now", icon: "star", can: () => false, run },
      ],
    });
    const bar = screen.getByRole("toolbar");
    expect(within(bar).getByTestId("glyph")).toBeTruthy();
    const off = within(bar).getByRole("button", { name: "Not now" });
    expect(off.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(off);
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(within(bar).getByRole("button", { name: "Signature" }));
    expect(run).toHaveBeenCalledOnce();
    expect(within(bar).getByRole("button", { name: "Bold" })).toBeTruthy();
  });

  it("ui.blockMenu adds and removes rows without a stray line", async () => {
    await import("../src/blocks/block-menu.tsx");
    const run = vi.fn();
    const editor = await mount({
      children: <OpenMenu />,
      ui: {
        blockMenu: {
          add: [
            { id: "send", label: "Send to Ada", run },
            { id: "never", label: "Never", when: () => false, run },
          ],
          remove: ["delete", "m-lang", "lock"],
        },
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const row = await screen.findByText("Send to Ada");
    expect(screen.queryByText("Delete")).toBeNull();
    expect(screen.queryByText("Never")).toBeNull();
    const menu = row.closest(".muharrir-menu");
    expect(menu?.querySelector("hr:last-child, hr + hr")).toBeNull();
    fireEvent.click(row);
    expect(run).toHaveBeenCalledWith(editor.blocks.list()[0]?.id, editor);
  });

  it("slots stand in reading order around the text, and may be functions of the editor", async () => {
    await mount({
      statusBar: true,
      slots: {
        header: <p data-testid="s1" />,
        beforeContent: <p data-testid="s2" />,
        afterContent: (e) => <p data-testid="s3">{e.getText()}</p>,
        footer: <p data-testid="s4" />,
      },
    });
    const at = (el: Element | null): number =>
      [...container.querySelectorAll("*")].indexOf(el as Element);
    const order = [
      screen.getByTestId("s1"),
      screen.getByRole("toolbar"),
      screen.getByTestId("s2"),
      screen.getByRole("textbox"),
      screen.getByTestId("s3"),
      container.querySelector(".muharrir-status"),
      screen.getByTestId("s4"),
    ].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(screen.getByTestId("s3").textContent).toBe("hello");
  });

  it("components take the place of the editor's parts and read the same editor", async () => {
    const Counts = (): React.JSX.Element => (
      <p data-testid="mine">{useEditor().getText().length}</p>
    );
    await mount({ statusBar: true, components: { StatusBar: Counts, Toolbar: () => <i>bar</i> } });
    expect(screen.getByTestId("mine").textContent).toBe("5");
    expect(screen.getByText("bar")).toBeTruthy();
    expect(container.querySelector(".muharrir-status, .muharrir-toolbar")).toBeNull();
  });

  it("classNames reach the parts next to the documented classes", async () => {
    await mount({
      statusBar: true,
      className: "host",
      classNames: { root: "r", editor: "e", toolbar: "t", content: "c", statusBar: "s" },
    });
    for (const both of [
      ".muharrir-root.r.host",
      ".muharrir-editor.e",
      ".muharrir-toolbar.t",
      ".muharrir-editor-body.c",
      ".muharrir-status.s",
    ])
      expect(container.querySelector(both), both).not.toBeNull();
  });

  it("a host's words replace the editor's for one editor only", async () => {
    const en = LOCALES["en"];
    if (!en) throw new Error("no English");
    await mount({
      toolbar: ["bold"],
      locale: { ...en, messages: { ...en.messages, "mark.bold": "Strong" } },
    });
    expect(screen.getByRole("button", { name: "Strong" })).toBeTruthy();
    cleanup();
    await mount({ toolbar: ["bold"] });
    expect(screen.getByRole("button", { name: "Bold" })).toBeTruthy();
  });
});
