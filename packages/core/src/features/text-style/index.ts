import {
  type CommandProps,
  type KernelExtension,
  KernelExtensionBuilder,
  KernelMarkBuilder,
  mergeAttributes,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import {
  FONT_FAMILY_TOKENS,
  sanitizeFontFamily,
  sanitizeFontSize,
  sanitizeTextColor,
  stepFontSize,
} from "./values.ts";

/** `textColor` attributes. */
export interface TextColorAttrs {
  /** A color token (`red`) or a hex value. */
  readonly color: string;
}
/** `fontSize` attributes. */
export interface FontSizeAttrs {
  /** A size token (`lg`) or whole/half pixels (`18px`). */
  readonly size: string;
}
/** `fontFamily` attributes. */
export interface FontFamilyAttrs {
  /** An allow-listed family id (`serif`, or a host id). */
  readonly family: string;
}
/** Options of `fontSize`. */
export interface FontSizeOptions {
  /** Smallest custom size in px (default 8). */
  readonly min: number;
  /** Largest custom size in px (default 96). */
  readonly max: number;
}
/** Options of `fontFamily`. */
export interface FontFamilyOptions {
  /** Allowed family ids; `sans`, `serif`, `mono` are styled by Muharrir, others need host CSS `[data-font="id"]`. */
  readonly families: readonly string[];
}

interface ValueMark {
  readonly id: "textColor" | "fontSize" | "fontFamily";
  /** Attribute name on the mark and the `data-*` it renders to. */
  readonly attr: "color" | "size" | "family";
  readonly data: "data-color" | "data-size" | "data-font";
  readonly description: string;
  readonly clean: (value: unknown) => string | null;
  /** The CSS declaration for a value that has no token class (hex colors, pixel sizes). */
  readonly style: (value: string) => string | null;
  readonly cmd: "TextColor" | "FontSize" | "FontFamily";
}

/** Build the extension of a "span with one value" mark; `clean` is read lazily so it can use feature options. */
function valueMark(spec: ValueMark): KernelExtension {
  return KernelMarkBuilder.create({
    name: spec.id,
    addAttributes() {
      return {
        [spec.attr]: {
          default: null,
          parseHTML: (el: HTMLElement) => spec.clean(el.getAttribute(spec.data)),
          renderHTML: (attrs: Record<string, unknown>) => {
            const v = typeof attrs[spec.attr] === "string" ? (attrs[spec.attr] as string) : null; // as-ok: just checked
            const style = v ? spec.style(v) : null;
            return v ? { [spec.data]: v, ...(style ? { style } : {}) } : {};
          },
        },
      };
    },
    parseHTML: () => [{ tag: `span[${spec.data}]` }],
    renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes), 0],
    renderMarkdown: (node, h) => h.renderChildren(node),
    addCommands() {
      return {
        [`set${spec.cmd}`]:
          (attrs: Record<string, string>) =>
          ({ commands }: { commands: { setMark(n: string, a: object): boolean } }) => {
            const value = spec.clean(attrs[spec.attr]);
            return value ? commands.setMark(this.name, { [spec.attr]: value }) : false;
          },
        [`unset${spec.cmd}`]:
          () =>
          ({ commands }: { commands: { unsetMark(n: string): boolean } }) =>
            commands.unsetMark(this.name),
      };
    },
  });
}

const hexStyle = (prop: string) => (v: string) => (v.startsWith("#") ? `${prop}:${v}` : null);

/** Text color: a token (adapts to dark mode) or a hex value. */
export const textColor: FeatureDefinition<"textColor"> = /* @__PURE__ */ defineFeature({
  id: "textColor",
  group: "mark",
  marks: ["textColor"],
  agent: { description: "Colored text.", attrs: { color: "color token (red, blue…) or hex" } },
  fidelity: [{ format: "markdown", drops: ["*"] }],
  sanitize: { marks: { textColor: (a) => orDrop("color", sanitizeTextColor(a["color"])) } },
  extensions: () => [
    valueMark({
      id: "textColor",
      attr: "color",
      data: "data-color",
      description: "Text color",
      clean: sanitizeTextColor,
      style: hexStyle("color"),
      cmd: "TextColor",
    }),
  ],
});

/** Font size: a scale token or custom pixels within the configured range. */
export const fontSize: FeatureDefinition<"fontSize", FontSizeOptions> =
  /* @__PURE__ */ defineFeature({
    id: "fontSize",
    group: "mark",
    marks: ["fontSize"],
    options: { min: 8, max: 96 },
    agent: { description: "Text size.", attrs: { size: "token (sm, lg, xl…) or px (18px)" } },
    fidelity: [{ format: "markdown", drops: ["*"] }],
    keymap: {
      increaseFontSize: {
        keys: ["Mod-Shift-."],
        description: "Increase the font size",
        command: "increaseFontSize",
      },
      decreaseFontSize: {
        keys: ["Mod-Shift-,"],
        description: "Decrease the font size",
        command: "decreaseFontSize",
      },
    },
    sanitize: (ctx) => ({
      marks: {
        fontSize: (a) =>
          orDrop("size", sanitizeFontSize(a["size"], ctx.options.min, ctx.options.max)),
      },
    }),
    extensions: (ctx) => [
      valueMark({
        id: "fontSize",
        attr: "size",
        data: "data-size",
        description: "Font size",
        clean: (v) => sanitizeFontSize(v, ctx.options.min, ctx.options.max),
        style: (v) => (v.endsWith("px") ? `font-size:${v}` : null),
        cmd: "FontSize",
      }),
      sizeStepper(ctx.options.min, ctx.options.max),
    ],
  });

/** `increaseFontSize` / `decreaseFontSize` and their shortcuts (Mod-Shift-. / Mod-Shift-,, as in Docs). */
function sizeStepper(min: number, max: number): KernelExtension {
  const step =
    (direction: 1 | -1) =>
    () =>
    ({ state, commands }: CommandProps): boolean => {
      const marks = state.storedMarks ?? state.selection.$from.marks();
      const size = marks.find((m) => m.type.name === "fontSize")?.attrs["size"];
      const next = stepFontSize(typeof size === "string" ? size : null, direction, min, max);
      if (next === null) return false;
      return next === ""
        ? commands.unsetMark("fontSize")
        : commands.setMark("fontSize", { size: next });
    };
  return KernelExtensionBuilder.create({
    name: "muharrirFontSizeStep",
    // Above the sub/superscript marks: with Shift held, ProseMirror also tries `Mod-.` (superscript) and the first keymap wins.
    priority: 1000,
    addCommands() {
      return { increaseFontSize: step(1), decreaseFontSize: step(-1) };
    },
    addKeyboardShortcuts() {
      const run = (name: "increaseFontSize" | "decreaseFontSize") => (): boolean =>
        (this.editor.commands as unknown as Record<string, () => boolean>)[name]?.() === true; // as-ok: dynamic command table
      return {
        "Mod-Shift-.": run("increaseFontSize"),
        "Mod-Shift->": run("increaseFontSize"),
        "Mod-Shift-,": run("decreaseFontSize"),
        "Mod-Shift-<": run("decreaseFontSize"),
      };
    },
  });
}

/** Font family: `sans`, `serif`, `mono` and any host-allowed ids. */
export const fontFamily: FeatureDefinition<"fontFamily", FontFamilyOptions> =
  /* @__PURE__ */ defineFeature({
    id: "fontFamily",
    group: "mark",
    marks: ["fontFamily"],
    options: { families: FONT_FAMILY_TOKENS },
    agent: { description: "Font family.", attrs: { family: "sans | serif | mono | host id" } },
    fidelity: [{ format: "markdown", drops: ["*"] }],
    sanitize: (ctx) => ({
      marks: {
        fontFamily: (a) => orDrop("family", sanitizeFontFamily(a["family"], ctx.options.families)),
      },
    }),
    extensions: (ctx) => [
      valueMark({
        id: "fontFamily",
        attr: "family",
        data: "data-font",
        description: "Font family",
        clean: (v) => sanitizeFontFamily(v, ctx.options.families),
        style: () => null,
        cmd: "FontFamily",
      }),
    ],
  });

/** A mark sanitizer result: the cleaned attributes, or `null` (drop the mark) when the value is invalid. */
function orDrop(attr: string, value: string | null): Record<string, unknown> | null {
  return value === null ? null : { [attr]: value };
}
