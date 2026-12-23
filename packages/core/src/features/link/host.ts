/** What the link popover shows about the host of an address (EC-LNK-03). */
export interface LinkHost {
  /** Host as typed (ASCII/punycode form is decoded in `unicode`). */
  readonly host: string;
  /** The host with punycode labels (`xn--`) decoded: what a person would read. */
  readonly unicode: string;
  /** `mixed-script` when one label mixes Latin with another alphabet (a classic look-alike trick), else `null`. */
  readonly warning: "mixed-script" | null;
}

const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;

const adapt = (delta: number, points: number, first: boolean): number => {
  let d = first ? Math.floor(delta / 700) : delta >> 1;
  d += Math.floor(d / points);
  let k = 0;
  for (; d > ((BASE - T_MIN) * T_MAX) >> 1; k += BASE) d = Math.floor(d / (BASE - T_MIN));
  return k + Math.floor(((BASE - T_MIN + 1) * d) / (d + 38));
};

/** RFC 3492 decoder for one label (without the `xn--` prefix); `null` when it is malformed. */
export function punycodeDecode(input: string): string | null {
  const cut = input.lastIndexOf("-");
  const out: number[] = [...input.slice(0, Math.max(0, cut))].map((c) => c.codePointAt(0) ?? 0);
  let n = 128;
  let bias = 72;
  let i = 0;
  for (let p = cut > 0 ? cut + 1 : 0; p < input.length; ) {
    const old = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      const c = input.charCodeAt(p++);
      const digit =
        c >= 48 && c <= 57
          ? c - 22
          : c >= 97 && c <= 122
            ? c - 97
            : c >= 65 && c <= 90
              ? c - 65
              : BASE;
      if (!(c < 128) || digit >= BASE) return null;
      i += digit * w;
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      w *= BASE - t;
    }
    bias = adapt(i - old, out.length + 1, old === 0);
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    if (n > 0x10ffff) return null;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

// module-state-ok: immutable lookup tables
const SCRIPTS = [
  "Latin",
  "Cyrillic",
  "Greek",
  "Armenian",
  "Hebrew",
  "Arabic",
  "Han",
  "Hiragana",
  "Katakana",
  "Hangul",
  "Thai",
];
// module-state-ok: immutable regular expressions (no `g` flag, so no lastIndex state)
const SCRIPT_TESTS = SCRIPTS.map((s) => new RegExp(String.raw`\p{Script=${s}}`, "u"));

/** Does a label use letters of Latin AND of another alphabet (digits and hyphens are neutral)? */
export function isMixedScript(label: string): boolean {
  const used = new Set<number>();
  for (const ch of label)
    for (const [i, re] of SCRIPT_TESTS.entries()) if (re.test(ch)) used.add(i);
  return used.has(0) && used.size > 1;
}

/** Describe the host of `href`: decoded for people, with a warning for look-alike (mixed alphabet) hosts. */
export function describeHost(href: string): LinkHost | null {
  const m = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@?#\s]*@)?(\[[^\]]*\]|[^/:?#\s]+)/i.exec(
    href.trim(),
  );
  const host = m?.[1];
  if (!host || host.startsWith("[")) return host ? { host, unicode: host, warning: null } : null;
  const labels = host
    .split(".")
    .map((l) => (/^xn--/i.test(l) ? (punycodeDecode(l.slice(4)) ?? l) : l));
  return {
    host,
    unicode: labels.join("."),
    warning: labels.some(isMixedScript) ? "mixed-script" : null,
  };
}
