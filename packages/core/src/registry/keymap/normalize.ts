/** A parsed key chord. `mod` means Cmd on macOS and Ctrl elsewhere. */
export interface KeyChord {
  readonly mod: boolean;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly key: string;
}

/** The minimal shape of a keyboard event (DOM `KeyboardEvent` satisfies it). */
export interface KeyDescriptor {
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly isComposing?: boolean;
}

const NAMED: Readonly<Record<string, string>> = {
  esc: "Escape",
  escape: "Escape",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  space: " ",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
};

function canonicalKey(raw: string): string {
  const named = NAMED[raw.toLowerCase()];
  if (named) return named;
  return raw.length === 1 ? raw.toLowerCase() : raw;
}

/** Parse `"Mod-Shift-b"` / `"Ctrl-Alt-ArrowUp"`. The final segment is the key (`-` itself is `"Mod--"`). */
export function parseKey(spec: string): KeyChord {
  const parts = spec.split("-");
  let key = parts.pop() ?? "";
  if (key === "" && parts.length > 0) {
    key = "-";
    parts.pop();
  }
  const has = (name: string): boolean => parts.some((p) => p.toLowerCase() === name);
  return {
    mod: has("mod"),
    ctrl: has("ctrl") || has("control"),
    meta: has("meta") || has("cmd") || has("command"),
    alt: has("alt") || has("option"),
    shift: has("shift"),
    key: canonicalKey(key),
  };
}

/** Canonical string for a chord on a platform (`Mod` resolved), e.g. `"Ctrl-Shift-b"`. */
export function formatChord(chord: KeyChord, isMac: boolean): string {
  const ctrl = chord.ctrl || (chord.mod && !isMac);
  const meta = chord.meta || (chord.mod && isMac);
  const out: string[] = [];
  if (ctrl) out.push("Ctrl");
  if (meta) out.push("Meta");
  if (chord.alt) out.push("Alt");
  if (chord.shift) out.push("Shift");
  out.push(chord.key);
  return out.join("-");
}

/** Normalize a binding spec for conflict checks and lookups. */
export function normalizeKey(spec: string, isMac: boolean): string {
  return formatChord(parseKey(spec), isMac);
}

/** Canonical string of an actual key event. */
export function eventKey(event: KeyDescriptor, isMac: boolean): string {
  return formatChord(
    {
      mod: false,
      ctrl: event.ctrlKey ?? false,
      meta: event.metaKey ?? false,
      alt: event.altKey ?? false,
      shift: event.shiftKey ?? false,
      // Shift+letter reports the upper-case letter; the chord already carries `shift`.
      key: canonicalKey(event.key),
    },
    isMac,
  );
}
