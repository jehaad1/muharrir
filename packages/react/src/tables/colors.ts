import type { MuharrirEditor } from "@muharrir/core";
import type { MenuEntry } from "../ui/menu.tsx";

// module-state-ok: immutable lookup
const COLORS = [
  "default",
  "gray",
  "brown",
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
] as const;

/** The swatch row for cell backgrounds; ids are `bg:<color>` (`default` clears). `current` is the shared background. */
export function cellColorEntry(editor: MuharrirEditor, current: string | null): MenuEntry {
  const t = editor.t;
  const now = (current ?? "default").replace(/-bg$/, "");
  return {
    kind: "swatches",
    id: "g-bg",
    label: t.t("table.cellColor"),
    swatches: COLORS.map((c) => ({
      id: `bg:${c}`,
      label: t.tx(`color.${c}`),
      css: c === "default" ? "transparent" : `var(--muharrir-${c}-bg)`,
      checked: c === now,
    })),
  };
}

/** Apply a `bg:<color>` choice to the selected cells. */
export function applyCellColor(editor: MuharrirEditor, id: string): boolean {
  if (!id.startsWith("bg:")) return false;
  const color = id.slice(3);
  return Boolean(
    editor.commands.setCellAttribute("background", color === "default" ? null : `${color}-bg`),
  );
}
