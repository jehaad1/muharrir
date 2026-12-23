import {
  createTranslator,
  LOCALES,
  type NestedDocument,
  type NestedDocumentStore,
} from "@muharrir/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReferencePicker } from "../src/islands/reference-picker.tsx";

const t = createTranslator(LOCALES["en"] as never);
const noop = (): void => undefined;
const empty = { type: "doc", content: [{ type: "paragraph" }] };

function store(seed: Record<string, string>): {
  store: NestedDocumentStore;
  docs: Map<string, NestedDocument>;
  searches: string[];
} {
  const docs = new Map(
    Object.entries(seed).map(([id, title]) => [id, { doc: empty as never, title }]),
  );
  const searches: string[] = [];
  return {
    docs,
    searches,
    store: {
      async load(id) {
        return { ok: true, value: docs.get(id) ?? null };
      },
      async save(id, value) {
        docs.set(id, value);
        return { ok: true, value: undefined };
      },
      async list(query) {
        searches.push(query.search);
        const needle = query.search.toLowerCase();
        return {
          ok: true,
          value: [...docs.entries()]
            .map(([id, d]) => ({ id, title: d.title ?? null }))
            .filter((d) => (d.title ?? "").toLowerCase().includes(needle)),
        };
      },
    },
  };
}

describe("EC-NST-38 · reference document picker", () => {
  it("lists documents, filters as you type, and picks with the keyboard (combobox semantics)", async () => {
    const s = store({ a: "Roadmap", b: "Retro notes", c: "Budget" });
    const onPick = vi.fn();
    render(<ReferencePicker store={s.store} t={t} onPick={onPick} />);
    const input = screen.getByRole("combobox", { name: "Search documents" });
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(3));
    fireEvent.change(input, { target: { value: "ret" } });
    await waitFor(() => expect(screen.getAllByRole("option")[0]?.textContent).toBe("Retro notes"));
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0]?.id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith({ id: "b", title: "Retro notes" });
  });

  it("ArrowDown moves the active option and wraps", async () => {
    const s = store({ a: "One", b: "Two" });
    render(<ReferencePicker store={s.store} t={t} onPick={noop} />);
    const input = screen.getByRole("combobox");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("offers to create a document for a new title, saving it under a fresh id", async () => {
    const s = store({ a: "Roadmap" });
    const onPick = vi.fn();
    render(<ReferencePicker store={s.store} t={t} onPick={onPick} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Meeting notes" } });
    const create = await screen.findByRole("option", { name: "Create “Meeting notes”" });
    fireEvent.click(create);
    await waitFor(() => expect(onPick).toHaveBeenCalled());
    const picked = onPick.mock.calls[0]?.[0] as { id: string; title: string };
    expect(picked.title).toBe("Meeting notes");
    expect(s.docs.get(picked.id)?.title).toBe("Meeting notes");
  });

  it("does not offer to create a title that already exists", async () => {
    const s = store({ a: "Roadmap" });
    render(<ReferencePicker store={s.store} t={t} onPick={noop} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "roadmap" } });
    // Nothing is offered for a pending search (its results are not in yet), then only the existing document.
    expect(screen.queryByRole("option", { name: /Create/ })).toBeNull();
    await waitFor(() => expect(screen.getAllByRole("option")[0]?.textContent).toBe("Roadmap"));
    expect(screen.queryByRole("option", { name: /Create/ })).toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("Esc cancels a change (and only then); with nothing to go back to it is left to the host", async () => {
    const s = store({ a: "Roadmap" });
    const onCancel = vi.fn();
    const { unmount } = render(
      <ReferencePicker store={s.store} t={t} onPick={noop} onCancel={onCancel} />,
    );
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    unmount();
    const outer = vi.fn();
    const view = render(<ReferencePicker store={s.store} t={t} onPick={noop} />);
    view.container.addEventListener("keydown", outer);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(outer).toHaveBeenCalled();
  });

  it("reports a failing list instead of throwing", async () => {
    const failing: NestedDocumentStore = {
      load: async () => ({ ok: true, value: null }),
      save: async () => ({ ok: true, value: undefined }),
      list: async () => ({ ok: false, error: new Error("offline") as never }),
    };
    render(<ReferencePicker store={failing} t={t} onPick={noop} />);
    expect(await screen.findByText("Couldn’t load the list of documents.")).toBeTruthy();
  });

  it("takes the focus only when asked (a block that scrolls into view must not steal it)", async () => {
    const s = store({ a: "Roadmap" });
    const first = render(<ReferencePicker store={s.store} t={t} onPick={noop} />);
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(document.activeElement).not.toBe(screen.getByRole("combobox"));
    first.unmount();
    render(<ReferencePicker store={s.store} t={t} onPick={noop} autoFocus />);
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });
});
