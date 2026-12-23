// @vitest-environment jsdom
import { EditorProvider, useCreateEditor } from "@muharrir/react";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Field, Row } from "../src/model.ts";
import { CellView } from "../src/ui/cell-view.tsx";
import { Choice } from "../src/ui/choice.tsx";
import { Panel } from "../src/ui/panel.tsx";
import { PropView } from "../src/ui/prop-view.tsx";
import { CTX, rows } from "./fixtures.ts";

vi.mock("../src/ui/context.tsx", () => ({
  useDatabaseUI: () => ({ t: (key: string) => key, dir: "ltr", ctx: CTX, users: undefined }),
}));

const OPTIONS = [
  { id: "bar", label: "Bar" },
  { id: "line", label: "Line" },
] as const;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const none = Object.assign([], { item: () => null });
  Range.prototype.getClientRects = () => none as unknown as DOMRectList; // as-ok: jsdom has no layout
  Element.prototype.scrollIntoView = () => undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 30)));
const button = (name: string): HTMLButtonElement => {
  const hit = host.ownerDocument.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  if (!hit) throw new Error(`no button "${name}"`);
  return hit;
};
const menu = (): HTMLElement | null => host.ownerDocument.querySelector('[role="menu"]');
const press = async (key: string): Promise<void> => {
  await act(async () => {
    const at = document.activeElement ?? document.body;
    at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  await settle();
};

function Harness({ onPanel }: { readonly onPanel: () => void }): React.JSX.Element {
  const editor = useCreateEditor({ preset: "mini" });
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [kind, setKind] = useState<"bar" | "line">("bar");
  return (
    <EditorProvider editor={editor}>
      <span ref={setAnchor} />
      <Panel anchor={anchor} dir="ltr" label="Options" onDismiss={onPanel}>
        <Choice label="Chart type" value={kind} options={OPTIONS} onChange={setKind} />
      </Panel>
    </EditorProvider>
  );
}

describe("Choice (the database's own select)", () => {
  it("names what is chosen, picks from a menu, and gives the focus back", async () => {
    await act(async () => root.render(<Harness onPanel={() => undefined} />));
    await settle();
    await act(async () => button("Chart type: Bar").click());
    await settle();
    const items = [...host.ownerDocument.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(items.map((i) => [i.textContent, i.getAttribute("aria-checked")])).toEqual([
      ["Bar", "true"],
      ["Line", "false"],
    ]);
    await act(async () => items[1]?.click());
    await settle();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button("Chart type: Line"));
  });

  it("Esc closes the menu first and the panel around it second", async () => {
    const onPanel = vi.fn();
    await act(async () => root.render(<Harness onPanel={onPanel} />));
    await settle();
    await act(async () => button("Chart type: Bar").click());
    await settle();
    expect(menu()).not.toBeNull();
    await press("Escape");
    expect(menu()).toBeNull();
    expect(onPanel).not.toHaveBeenCalled();
    await press("Escape");
    expect(onPanel).toHaveBeenCalledTimes(1);
  });
});

describe("properties outside the table", () => {
  const show = async (field: Field, value: Row["values"][string]): Promise<string> => {
    const row = rows([{ [field.id]: value }])[0];
    if (!row) throw new Error("no row");
    await act(async () => root.render(<PropView row={row} field={field} className="p" />));
    return host.textContent ?? "";
  };
  it("a number and a ticked box carry their field's name; an empty value and an unticked box show nothing", async () => {
    expect(await show({ id: "n", name: "Estimate (h)", type: "number" }, 3)).toBe("Estimate (h) 3");
    expect(await show({ id: "c", name: "Done", type: "checkbox" }, true)).toBe("✓ Done");
    expect(await show({ id: "c", name: "Done", type: "checkbox" }, false)).toBe("");
    expect(await show({ id: "n", name: "Estimate (h)", type: "number" }, null)).toBe("");
  });
});

describe("a failed formula in a cell", () => {
  const field: Field = {
    id: "f",
    name: "F",
    type: "formula",
    expression: "1/0",
    resultType: "number",
  };
  it.each([
    ["#DIV/0", "database.cell.failed.zero"],
    ["#TYPE", "database.cell.failed.type"],
    ["#SOMETHING-NEW", "database.cell.failed.formula"],
  ])("says why in words and never shows the code %s", async (error, words) => {
    await act(async () =>
      root.render(
        <CellView
          field={field}
          value={{ error, message: "detail" } as never} // as-ok: also a code this version does not know
          ctx={CTX}
          t={((key: string) => key) as never} // as-ok: the key stands for its text
          users={undefined}
        />,
      ),
    );
    expect(host.textContent).toBe(words);
    expect(host.textContent).not.toContain("#");
  });
});
