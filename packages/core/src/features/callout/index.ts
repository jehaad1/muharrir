import { createBlockMarkdownSpec, KernelNodeBuilder, mergeAttributes } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { type BlockAttrs, type ColorValue, sanitizeColor } from "../../schema/attrs.ts";

export { parseCalloutAlert, VARIANT_OF_ALERT } from "./alert.ts";

import { sanitizeUrl } from "../../schema/url-policy.ts";

/** Callout visual/semantic variants. */
export type CalloutVariant =
  | "info"
  | "success"
  | "warning"
  | "danger"
  | "note"
  | "tip"
  | "neutral"
  | "custom";
/** Callout attributes (`docs/internals/schema.md §4.1`). */
export interface CalloutAttrs extends BlockAttrs {
  /** `null` = `info`. */
  readonly variant: CalloutVariant | null;
  /** `null` = the variant's default icon. */
  readonly iconKind: "emoji" | "icon" | "image" | "none" | null;
  readonly icon: string | null;
  /** Used when `variant` is `custom`. */
  readonly color: ColorValue | null;
}

// module-state-ok: immutable lookup tables, never mutated
const VARIANTS: readonly string[] = [
  "info",
  "success",
  "warning",
  "danger",
  "note",
  "tip",
  "neutral",
  "custom",
];
const ICON_KINDS: readonly string[] = ["emoji", "icon", "image", "none"];
/** Variants with a lossless GFM alert spelling; every other combination uses the `:::callout` container. */
const ALERT_OF: Readonly<Record<string, string>> = {
  info: "NOTE",
  tip: "TIP",
  warning: "WARNING",
  danger: "CAUTION",
};
/** Clean callout attributes from untrusted input. */
export function sanitizeCallout(a: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const variant =
    typeof a["variant"] === "string" && VARIANTS.includes(a["variant"]) ? a["variant"] : null;
  const kind =
    typeof a["iconKind"] === "string" && ICON_KINDS.includes(a["iconKind"]) ? a["iconKind"] : null;
  let icon = typeof a["icon"] === "string" ? a["icon"].trim() : null;
  if (kind === "image") icon = icon ? sanitizeUrl(icon.slice(0, 2048)) : null;
  else icon = icon && kind && kind !== "none" ? icon.slice(0, 64) : null;
  return {
    ...a,
    variant,
    iconKind: kind,
    icon: icon || null,
    color: sanitizeColor(a["color"]),
  };
}

const spec = createBlockMarkdownSpec({
  nodeName: "callout",
  allowedAttributes: ["variant", "iconKind", "icon", "color"],
});

const isCanonical = (a: Record<string, unknown>): boolean =>
  (typeof a["variant"] !== "string" || a["variant"] in ALERT_OF) &&
  !a["iconKind"] &&
  !a["icon"] &&
  !a["color"];

/** The element whose children are the callout's content: `.muharrir-callout__body`, else the `<aside>` itself. */
function bodyOf(el: Node): HTMLElement {
  const root = el as HTMLElement;
  return root.querySelector<HTMLElement>(".muharrir-callout__body") ?? root;
}

/** Highlighted note blocks (container of blocks). */
export const callout: FeatureDefinition<"callout"> = /* @__PURE__ */ defineFeature({
  id: "callout",
  group: "structure",
  requires: ["paragraph"],
  nodes: ["callout"],
  blockAttrs: {
    types: ["callout"],
    keys: ["id", "dir", "textAlign", "textColor", "backgroundColor", "indent", "lineHeight"],
  },
  agent: {
    description: "A highlighted callout containing blocks.",
    attrs: {
      variant: "info|success|warning|danger|note|tip|neutral|custom (null = info)",
      iconKind: "emoji|icon|image|none or null",
      icon: "emoji char / icon id / image URL",
      color: "color token or #hex when variant is custom",
    },
  },
  sanitize: { nodes: { callout: sanitizeCallout } },
  fidelity: [
    {
      format: "markdown",
      drops: ["dir", "textAlign", "textColor", "backgroundColor", "indent", "lineHeight"],
    },
  ],
  extensions: () => [
    KernelNodeBuilder.create({
      name: "callout",
      group: "block",
      content: "block+",
      defining: true,
      addAttributes() {
        const data = (name: string) => ({
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`),
          renderHTML: (attrs: Record<string, unknown>) =>
            typeof attrs[name] === "string" ? { [`data-${name}`]: attrs[name] } : {},
        });
        return {
          variant: data("variant"),
          iconKind: { ...data("icon-kind"), rendered: false },
          icon: { ...data("icon"), rendered: false },
          color: data("color"),
        };
      },
      parseHTML: () => [
        // Foreign/hostile markup may lack the body wrapper: fall back to the element itself, never `null`.
        { tag: "aside.muharrir-callout", contentElement: bodyOf },
        { tag: "aside[data-variant]", contentElement: bodyOf },
      ],
      renderHTML: ({ node, HTMLAttributes }) => {
        const kind = node.attrs["iconKind"] as string | null;
        const icon = node.attrs["icon"] as string | null;
        const hasGlyph = (kind === "emoji" || kind === "icon") && icon;
        return [
          "aside",
          mergeAttributes(HTMLAttributes, {
            class: "muharrir-callout",
            role: "note",
            ...(kind ? { "data-icon-kind": kind } : {}),
            ...(icon && kind ? { "data-icon": icon } : {}),
          }),
          [
            "span",
            { class: "muharrir-callout__icon", contenteditable: "false", "aria-hidden": "true" },
            ...(hasGlyph && kind === "emoji" ? [icon] : []),
          ],
          ["div", { class: "muharrir-callout__body" }, 0],
        ];
      },
      addCommands() {
        return {
          setCallout:
            (attrs?: { variant?: CalloutVariant | null }) =>
            ({ commands }) =>
              commands.wrapIn(this.name, attrs),
          unsetCallout:
            () =>
            ({ commands }) =>
              commands.lift(this.name),
        };
      },
      markdownTokenName: "callout",
      markdownTokenizer: spec.markdownTokenizer,
      parseMarkdown: spec.parseMarkdown,
      renderMarkdown: (node, h) => {
        const attrs = (node.attrs ?? {}) as Record<string, unknown>;
        if (!isCanonical(attrs)) return spec.renderMarkdown(node, h);
        const alert = ALERT_OF[(attrs["variant"] as string | null) ?? "info"] ?? "NOTE";
        const body = h.renderChildren(node.content ?? [], "\n\n");
        return [`> [!${alert}]`, ...body.split("\n").map((l) => (l === "" ? ">" : `> ${l}`))].join(
          "\n",
        );
      },
    }),
  ],
});
