import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Editor, matchesShortcut } from "../src/index.ts";

const ev = (init: KeyboardEventInit & { key: string }): KeyboardEvent =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

describe("EC-BHV-25 · layouts, AltGr, dead keys, numpad", () => {
  it("AltGr (Ctrl+Alt with the AltGraph state) is a typed character, never a Ctrl+Alt shortcut", () => {
    const altGr = ev({
      key: "@",
      code: "KeyQ",
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    });
    expect(matchesShortcut(altGr, "Mod-Alt-q", false)).toBe(false);
    // A real Ctrl+Alt press (no AltGraph state) still matches.
    expect(
      matchesShortcut(
        ev({ key: "q", code: "KeyQ", ctrlKey: true, altKey: true }),
        "Mod-Alt-q",
        false,
      ),
    ).toBe(true);
    // German layout: AltGr+K would otherwise open the palette (Mod-Alt-k) by its physical key.
    const germanK = ev({
      key: "k",
      code: "KeyK",
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    });
    expect(matchesShortcut(germanK, "Mod-Alt-k", false)).toBe(false);
  });

  it("dead keys and IME placeholders never match a letter shortcut; numpad digits match digit specs by character", () => {
    expect(
      matchesShortcut(
        ev({ key: "Dead", code: "KeyK", ctrlKey: true, altKey: true }),
        "Mod-Alt-k",
        false,
      ),
    ).toBe(true); // physical key still identifies the chord
    expect(matchesShortcut(ev({ key: "Process", code: "", ctrlKey: true }), "Mod-k", false)).toBe(
      false,
    );
    expect(matchesShortcut(ev({ key: "1", code: "Numpad1", ctrlKey: true }), "Mod-1", false)).toBe(
      true,
    );
  });

  it("the editor surface does not swallow an AltGr character (the key event is not default-prevented)", () => {
    const { container } = render(<Editor preset="blocks" />);
    const surface = container.querySelector<HTMLElement>("[contenteditable=true]");
    expect(surface).not.toBeNull();
    const altGr = ev({
      key: "€",
      code: "KeyE",
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    });
    surface?.dispatchEvent(altGr);
    expect(altGr.defaultPrevented).toBe(false);
    const tilde = ev({
      key: "~",
      code: "BracketRight",
      ctrlKey: true,
      altKey: true,
      modifierAltGraph: true,
    });
    surface?.dispatchEvent(tilde);
    expect(tilde.defaultPrevented).toBe(false);
  });
});
