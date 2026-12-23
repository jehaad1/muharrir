/** True on Apple platforms (⌘ instead of Ctrl). Safe on the server (returns false). */
export function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform ?? navigator.platform ?? "");
}

/**
 * Human-readable form of a declared key (`Mod-Shift-k` → `Ctrl+Shift+K` / `⇧⌘K`).
 * @example
 * ```tsx
 * import { formatShortcut } from "@muharrir/react";
 *
 * formatShortcut("Mod-Shift-x", true); // "⇧⌘X"
 * ```
 */
export function formatShortcut(key: string, apple: boolean = isApplePlatform()): string {
  const parts = key.split("-");
  const last = parts.pop() ?? "";
  const main = last.length === 1 ? last.toUpperCase() : last;
  if (!apple) return [...parts, main].join("+").replace("Mod", "Ctrl");
  // Apple's own order, whatever order the key was declared in: ⌃⌥⇧⌘.
  return "Ctrl⌃-Alt⌥-Shift⇧-Mod⌘"
    .split("-")
    .map((k) => (parts.includes(k.slice(0, -1)) ? k.slice(-1) : ""))
    .concat(main)
    .join("");
}

/**
 * Does a keydown match a declared chord (`Mod-Alt-k`)? Letters and digits also match by physical key (`KeyK`,
 * `Digit1`) so the chord works on non-Latin layouts and when Option/AltGr changes the produced character (EC-INP-22).
 */
export function matchesShortcut(
  e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"> & {
    getModifierState?: (key: string) => boolean;
  },
  spec: string,
  apple: boolean = isApplePlatform(),
): boolean {
  const parts = spec.split("-");
  const main = parts.pop() ?? "";
  const want = new Set(parts);
  // AltGr reports Ctrl+Alt on Windows layouts but types a character (`@`, `€`, `\`): never a Ctrl+Alt shortcut.
  if (want.has("Alt") && e.getModifierState?.("AltGraph") === true) return false;
  const mod = apple ? e.metaKey : e.ctrlKey;
  if (want.has("Mod") !== mod) return false;
  if (want.has("Alt") !== e.altKey) return false;
  if (want.has("Shift") !== e.shiftKey) return false;
  // The other platform's primary modifier must not be held.
  if (apple ? e.ctrlKey : e.metaKey) return false;
  if (main.length === 1) {
    const upper = main.toUpperCase();
    const code = /[0-9]/.test(main) ? `Digit${main}` : `Key${upper}`;
    return e.key.toLowerCase() === main.toLowerCase() || e.code === code;
  }
  return e.key === main || e.code === main;
}
