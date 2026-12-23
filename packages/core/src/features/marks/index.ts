import type { FeatureDefinition } from "../../registry/types.ts";
import { defineSimpleMark } from "./define-mark.ts";

/** Bold (`<strong>`). */
export const bold: FeatureDefinition<"bold"> = /* @__PURE__ */ defineSimpleMark({
  id: "bold",
  description: "Bold text.",
  tag: "strong",
  command: "Bold",
  shortcuts: ["Mod-b", "Mod-B"],
  parse: [
    { tag: "strong" },
    { tag: "b", getAttrs: (node) => (node as HTMLElement).style.fontWeight !== "normal" && null },
    { style: "font-weight=400", clearMark: (mark) => mark.type.name === "bold" },
    {
      style: "font-weight",
      getAttrs: (value) => /^(bold(er)?|[5-9]\d{2,})$/.test(value as string) && null,
    },
  ],
  inputRegexes: [
    /(?:^|\s)(\*\*(?!\s+\*\*)((?:[^*]+))\*\*(?!\s+\*\*))$/,
    // `__x__` is handled by the behaviors' boundary-aware rule (never mid-word).
  ],
  markdown: { token: "strong", delimiter: "**" },
});

/** Italic (`<em>`). */
export const italic: FeatureDefinition<"italic"> = /* @__PURE__ */ defineSimpleMark({
  id: "italic",
  description: "Italic text.",
  tag: "em",
  command: "Italic",
  shortcuts: ["Mod-i", "Mod-I"],
  parse: [
    { tag: "em" },
    { tag: "i", getAttrs: (node) => (node as HTMLElement).style.fontStyle !== "normal" && null },
    { style: "font-style=normal", clearMark: (mark) => mark.type.name === "italic" },
    { style: "font-style=italic" },
  ],
  inputRegexes: [
    /(?:^|\s)(\*(?!\s+\*)((?:[^*]+))\*(?!\s+\*))$/,
    // `_x_` is handled by the behaviors' boundary-aware rule (never mid-word, EC-INP-06).
  ],
  markdown: { token: "em", delimiter: "*" },
});

/** Underline (`<u>`; not expressible in Markdown). */
export const underline: FeatureDefinition<"underline"> = /* @__PURE__ */ defineSimpleMark({
  id: "underline",
  description: "Underlined text.",
  tag: "u",
  command: "Underline",
  shortcuts: ["Mod-u", "Mod-U"],
  parse: [
    { tag: "u" },
    {
      style: "text-decoration",
      consuming: false,
      getAttrs: (value) => ((value as string).includes("underline") ? {} : false),
    },
  ],
});

/** Strikethrough (`<s>`). */
export const strike: FeatureDefinition<"strike"> = /* @__PURE__ */ defineSimpleMark({
  id: "strike",
  description: "Strikethrough text.",
  tag: "s",
  command: "Strike",
  shortcuts: ["Mod-Shift-s", "Mod-Shift-x"],
  parse: [
    { tag: "s" },
    { tag: "del" },
    { tag: "strike" },
    {
      style: "text-decoration",
      consuming: false,
      getAttrs: (value) => ((value as string).includes("line-through") ? {} : false),
    },
  ],
  inputRegexes: [/(?:^|\s)(~~(?!\s+~~)((?:[^~]+))~~(?!\s+~~))$/],
  markdown: { token: "del", delimiter: "~~" },
});

/** Subscript (`<sub>`). */
export const subscript: FeatureDefinition<"subscript"> = /* @__PURE__ */ defineSimpleMark({
  id: "subscript",
  description: "Subscript text.",
  tag: "sub",
  command: "Subscript",
  shortcuts: ["Mod-,"],
  excludes: "superscript",
  // `~x~` (single tilde): not paths (`~/dir/~`) and never the start of `~~strike~~`.
  inputRegexes: [/(?<!~)(~(?![\s~])((?:[^~\s/]+))~(?!~))$/],
  parse: [
    { tag: "sub" },
    { style: "vertical-align", getAttrs: (value) => (value === "sub" ? null : false) },
  ],
});

/** Superscript (`<sup>`). */
export const superscript: FeatureDefinition<"superscript"> = /* @__PURE__ */ defineSimpleMark({
  id: "superscript",
  description: "Superscript text.",
  tag: "sup",
  command: "Superscript",
  shortcuts: ["Mod-."],
  excludes: "subscript",
  inputRegexes: [/(\^(?!\s)((?:[^^\s]+))\^)$/],
  parse: [
    { tag: "sup" },
    { style: "vertical-align", getAttrs: (value) => (value === "super" ? null : false) },
  ],
});

export { code, highlight } from "./code-highlight.ts";
