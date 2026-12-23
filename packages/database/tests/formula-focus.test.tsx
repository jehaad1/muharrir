// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Field } from "../src/model.ts";
import { FormulaEditor } from "../src/ui/formula-editor.tsx";

vi.mock("../src/ui/context.tsx", () => ({
  useDatabaseUI: () => ({
    t: (key: string) => key,
    fields: [{ id: "hours", name: "Estimate (h)", type: "number" }],
  }),
}));

function Harness(): React.JSX.Element {
  const [draft, setDraft] = useState<Extract<Field, { type: "formula" }>>({
    id: "formula",
    name: "Formula",
    type: "formula",
    expression: "",
    resultType: "number",
  });
  return (
    <FormulaEditor
      draft={draft}
      error={null}
      onChange={(next) => {
        if (next.type === "formula") setDraft(next);
      }}
    />
  );
}

it("EC-DBE-17 field insertion returns focus and the caret before any animation frame", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
  try {
    await act(async () => root.render(<Harness />));
    const area = host.querySelector("textarea");
    const button = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "Estimate (h)",
    );
    if (!area || !button) throw new Error("missing formula controls");
    area.focus();
    area.setSelectionRange(0, 0);
    button.focus();
    await act(async () => button.click());
    expect(area.value).toBe('prop("Estimate (h)")');
    expect(document.activeElement).toBe(area);
    expect(area.selectionStart).toBe(area.value.length);
    expect(area.selectionEnd).toBe(area.value.length);
  } finally {
    await act(async () => root.unmount());
    frame.mockRestore();
    host.remove();
  }
});
