import { isBlockId } from "../../ids/generate.ts";
import { type KernelExtension, KernelExtensionBuilder } from "../../kernel/index.ts";
import { type BlockAttrKey, defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import {
  sanitizeAlign,
  sanitizeColor,
  sanitizeDir,
  sanitizeIndent,
  sanitizeLang,
  sanitizeLineHeight,
} from "../../schema/attrs.ts";
import { dirAutoPlugin } from "./dir-auto.ts";

type HtmlAttrs = Record<string, string>;
interface AttrSpec {
  readonly default: null;
  parseHTML(el: HTMLElement): unknown;
  renderHTML(attrs: Record<string, unknown>): HtmlAttrs;
}

const hexOf = (value: unknown): string | null =>
  typeof value === "string" && /^#[0-9a-f]{3,8}$/i.test(value) ? value : null;

/** Attribute definitions (parse + render) for every block attribute key. */
const SPECS: Readonly<Record<BlockAttrKey, AttrSpec>> = {
  id: {
    default: null,
    parseHTML: (el) => {
      const raw = el.getAttribute("data-id");
      return raw && isBlockId(raw) ? raw : null;
    },
    renderHTML: (a) => (typeof a["id"] === "string" ? { "data-id": a["id"] } : {}),
  },
  dir: {
    default: null,
    parseHTML: (el) => sanitizeDir(el.getAttribute("dir")),
    renderHTML: (a) => (typeof a["dir"] === "string" ? { dir: a["dir"] } : {}),
  },
  textAlign: {
    default: null,
    parseHTML: (el) => sanitizeAlign(el.getAttribute("data-align") ?? el.style.textAlign),
    renderHTML: (a) =>
      typeof a["textAlign"] === "string" && a["textAlign"] !== "start"
        ? { "data-align": a["textAlign"], style: `text-align:${a["textAlign"]}` }
        : {},
  },
  textColor: {
    default: null,
    parseHTML: (el) => sanitizeColor(el.getAttribute("data-color")),
    renderHTML: (a) => {
      const hex = hexOf(a["textColor"]);
      return typeof a["textColor"] === "string"
        ? { "data-color": a["textColor"], ...(hex ? { style: `color:${hex}` } : {}) }
        : {};
    },
  },
  backgroundColor: {
    default: null,
    parseHTML: (el) => sanitizeColor(el.getAttribute("data-bg")),
    renderHTML: (a) => {
      const hex = hexOf(a["backgroundColor"]);
      return typeof a["backgroundColor"] === "string"
        ? { "data-bg": a["backgroundColor"], ...(hex ? { style: `background-color:${hex}` } : {}) }
        : {};
    },
  },
  indent: {
    default: null,
    parseHTML: (el) => sanitizeIndent(el.getAttribute("data-indent")),
    renderHTML: (a) =>
      typeof a["indent"] === "number" ? { "data-indent": String(a["indent"]) } : {},
  },
  locked: {
    default: null,
    parseHTML: (el) => (el.getAttribute("data-locked") === "true" ? true : null),
    renderHTML: (a) => (a["locked"] === true ? { "data-locked": "true" } : {}),
  },
  lang: {
    default: null,
    parseHTML: (el) => sanitizeLang(el.getAttribute("lang")),
    renderHTML: (a) => (typeof a["lang"] === "string" ? { lang: a["lang"] } : {}),
  },
  lineHeight: {
    default: null,
    parseHTML: (el) => sanitizeLineHeight(el.getAttribute("data-line-height")),
    renderHTML: (a) =>
      a["lineHeight"] !== null && a["lineHeight"] !== undefined
        ? { "data-line-height": String(a["lineHeight"]) }
        : {},
  },
};

/** The `blockAttrs` system feature: global block attributes for every type that declared them. */
export const blockAttrs: FeatureDefinition<"blockAttrs"> = /* @__PURE__ */ defineFeature({
  id: "blockAttrs",
  group: "system",
  extensions(ctx): readonly KernelExtension[] {
    const byKey = new Map<BlockAttrKey, string[]>();
    for (const [type, declared] of ctx.blockTypes) {
      // Every block that has an id can be locked (EC-MOD-04): no feature has to declare it.
      let keys: readonly BlockAttrKey[] = declared.includes("id")
        ? [...declared, "locked"]
        : declared;
      // The language of a part (WCAG 3.1.2) belongs on the blocks that hold running text.
      if (declared.includes("lineHeight")) keys = [...keys, "lang"];
      for (const key of keys) {
        const list = byKey.get(key) ?? [];
        list.push(type);
        byKey.set(key, list);
      }
    }
    const globals = [...byKey.entries()].map(([key, types]) => {
      const spec = SPECS[key];
      return {
        types,
        attributes: {
          [key]: {
            default: spec.default,
            parseHTML: spec.parseHTML,
            renderHTML: spec.renderHTML,
          },
        },
      };
    });
    return [
      KernelExtensionBuilder.create({
        name: "muharrirBlockAttrs",
        addGlobalAttributes() {
          return globals;
        },
        addProseMirrorPlugins() {
          return [dirAutoPlugin()];
        },
      }),
    ];
  },
});
