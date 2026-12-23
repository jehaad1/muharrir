import { createEmbedsApi } from "../../editor/embeds-api.ts";
import { type LazyChunk, lazyChunk } from "../../internal/lazy-marks.ts";
import {
  DOMSerializer,
  KernelNodeBuilder,
  mergeAttributes,
  type ProseNode,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { sanitizeUrl } from "../../schema/url-policy.ts";
import { type MediaAlign, sanitizeBase } from "../media/attrs.ts";
import { type EmbedContext, resolveEmbed } from "./providers.ts";
import type { EmbedDomView, EmbedLabels, EmbedViewConfig, EmbedViewProps } from "./view.ts";

/**
 * The embed view's chunk (the frame's states, its cover and timers): fetched by the first embed an editor draws
 * (internal; tests load it up front).
 *
 * @example
 * await embedViewChunk.load();
 * @since 1.0.0
 */
export const embedViewChunk: LazyChunk<typeof import("./view.ts")> = /* @__PURE__ */ lazyChunk(
  () => import("./view.ts"),
);

/**
 * An embed's node view: the real one when its chunk is here; else the figure `renderHTML` draws, taken over in place
 * by the real view when the chunk arrives (a changed node before that simply draws again).
 */
function lazyEmbedView(config: EmbedViewConfig, props: EmbedViewProps): EmbedDomView {
  const ready = embedViewChunk.peek();
  if (ready) return ready.embedView(config, props);
  const doc = props.editor.options.element?.ownerDocument ?? globalThis.document;
  const rendered = DOMSerializer.renderSpec(
    doc,
    config.render(props.node, props.HTMLAttributes) as never, // as-ok: the DOMOutputSpec renderHTML builds
  );
  const contentDOM = rendered.contentDOM ?? null;
  // The frame waits for its view: a `load` (or a refusal) before the view listens would leave it "loading".
  const iframe = rendered.dom instanceof Element ? rendered.dom.querySelector("iframe") : null;
  const src = iframe?.getAttribute("src") ?? null;
  if (src) iframe?.removeAttribute("src");
  let real: EmbedDomView | null = null;
  let gone = false;
  embedViewChunk.load().then(
    (m) => {
      if (gone) return;
      if (src) iframe?.setAttribute("src", src); // its events come after this task, when the view listens
      real = m.embedView(config, props, rendered);
    },
    () => {
      if (src && !gone) iframe?.setAttribute("src", src); // offline chunk: the plain frame, as `renderHTML` draws it
    },
  );
  return {
    dom: rendered.dom as HTMLElement, // as-ok: the spec's root is a <figure>
    contentDOM,
    update: (node) => (real ? real.update(node) : node.sameMarkup(props.node)),
    ignoreMutation: (m) =>
      real
        ? real.ignoreMutation(m)
        : !(contentDOM?.contains(m.target) ?? false) && m.type !== "selection",
    stopEvent: (event) => real?.stopEvent(event) ?? false,
    destroy: () => {
      gone = true;
      real?.destroy();
    },
  };
}

export {
  EMBED_PROVIDER_HOSTS,
  type EmbedContext,
  type EmbedSpec,
  embedFrameSources,
  resolveEmbed,
} from "./providers.ts";

/** Embed attributes (`docs/internals/schema.md §4.7`). The stored value is the ORIGINAL page URL; the iframe URL is derived at render. */
export interface EmbedAttrs {
  readonly id: string | null;
  readonly url: string | null;
  readonly provider: string | null;
  readonly align: MediaAlign | null;
  readonly width: number | null;
  readonly aspectRatio: number | null;
}
/** Bookmark attributes: a link card whose metadata is a cached snapshot. */
export interface BookmarkAttrs {
  readonly id: string | null;
  readonly url: string | null;
  readonly title: string | null;
  readonly description: string | null;
  readonly image: string | null;
  readonly favicon: string | null;
  readonly siteName: string | null;
  readonly fetchedAt: number | null;
}

/** Options of the embed feature. */
export interface EmbedOptions {
  /** Hosts allowed as Twitch `parent`s (default: the page's own hostname when a DOM exists). */
  readonly parents: readonly string[] | null;
  /** Extra HTTPS hosts that may be framed as-is (the generic-iframe allow-list). Empty by default. */
  readonly allowHosts: readonly string[];
  /** Render a click-to-load card instead of an iframe (privacy: nothing third-party loads before consent, EC-EMB-06). */
  readonly clickToLoad: boolean;
  /** Frame YouTube from `youtube-nocookie.com` (privacy-enhanced mode) whatever address was pasted. Off by default. */
  readonly noCookie: boolean;
}

const HTTPS = { schemes: ["https"], allowRelative: false } as const;
const HTTP = { schemes: ["https", "http"], allowRelative: false } as const;
const str = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.slice(0, max) : null;

/** Resolve a possibly relative metadata URL against the page URL, then validate it (EC-EMB-09). */
function metaUrl(value: unknown, base: string | null, images: boolean): string | null {
  if (typeof value !== "string" || value === "") return null;
  try {
    const abs = base ? new URL(value, base).toString() : value;
    return sanitizeUrl(abs.slice(0, 4096), { ...HTTP, allowDataImages: images && false });
  } catch {
    return null;
  }
}

const sanitizeEmbed = (a: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const base = sanitizeBase({ ...a, src: null, uploadId: null }, HTTP);
  const url = sanitizeUrl(typeof a["url"] === "string" ? a["url"].slice(0, 4096) : null, HTTPS);
  return {
    ...a,
    url,
    provider:
      typeof a["provider"] === "string" && /^[a-z0-9-]{1,32}$/.test(a["provider"])
        ? a["provider"]
        : null,
    align: base["align"],
    width: base["width"],
    aspectRatio: base["aspectRatio"],
  };
};

const sanitizeBookmark = (a: Readonly<Record<string, unknown>>): Record<string, unknown> => {
  const url = sanitizeUrl(typeof a["url"] === "string" ? a["url"].slice(0, 4096) : null, HTTP);
  const fetchedAt =
    typeof a["fetchedAt"] === "number" && Number.isFinite(a["fetchedAt"]) && a["fetchedAt"] > 0
      ? Math.floor(a["fetchedAt"])
      : null;
  return {
    ...a,
    url,
    // Text is stored raw and only ever rendered through DOM APIs; length-capped against hostile metadata.
    title: str(a["title"], 300),
    description: str(a["description"], 600),
    siteName: str(a["siteName"], 120),
    image: metaUrl(a["image"], url, true),
    favicon: metaUrl(a["favicon"], url, true),
    fetchedAt,
  };
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** A link card (also the fallback when a URL cannot be framed). */
/**
 * The attributes of a provider's player frame.
 *
 * @param resolved - The provider's resolved player.
 * @returns The `<iframe>` attributes, with the fewest sandbox flags a player needs.
 */
function frameAttrs(resolved: {
  readonly src: string;
  readonly title: string;
  readonly allow: string;
}): Record<string, string> {
  return {
    src: resolved.src,
    title: resolved.title,
    loading: "lazy",
    allow: resolved.allow,
    // `allow` already grants full screen for most players; naming it twice makes the browser warn.
    ...(/\bfullscreen\b/.test(resolved.allow) ? {} : { allowfullscreen: "" }),
    referrerpolicy: "strict-origin-when-cross-origin",
    // The fewest flags a player needs: its own script and storage, a link out to the site, full screen.
    sandbox: "allow-scripts allow-same-origin allow-popups allow-presentation",
  };
}

function card(
  cls: string,
  url: string | null,
  title: string,
  description: string | null,
  image: string | null,
  favicon: string | null,
  site: string,
): unknown[] {
  return [
    "a",
    {
      class: cls,
      ...(url ? { href: url, rel: "noopener noreferrer nofollow", target: "_blank" } : {}),
    },
    [
      "span",
      { class: "muharrir-bookmark__body" },
      ["span", { class: "muharrir-bookmark__title" }, title],
      ...(description ? [["span", { class: "muharrir-bookmark__description" }, description]] : []),
      [
        "span",
        { class: "muharrir-bookmark__site" },
        ...(favicon
          ? [
              [
                "img",
                {
                  src: favicon,
                  alt: "",
                  width: "16",
                  height: "16",
                  loading: "lazy",
                  referrerpolicy: "no-referrer",
                },
              ],
            ]
          : []),
        site,
      ],
    ],
    ...(image
      ? [
          [
            "span",
            { class: "muharrir-bookmark__image" },
            ["img", { src: image, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }],
          ],
        ]
      : []),
  ];
}

/** Embedded third-party content (YouTube, Vimeo, Figma, …) from an allow-listed provider. */
export const embed: FeatureDefinition<"embed", EmbedOptions> = /* @__PURE__ */ defineFeature({
  id: "embed",
  group: "media",
  requires: ["paragraph"],
  nodes: ["embed"],
  options: { parents: null, allowHosts: [], clickToLoad: false, noCookie: false },
  blockAttrs: { types: ["embed"], keys: ["id", "dir"] },
  agent: {
    description:
      "Embedded content from an allow-listed provider (the stored value is the page URL).",
    attrs: {
      url: "https page URL (YouTube, Vimeo, Loom, Figma, Spotify, …)",
      align: "start|center|end|full",
      width: "percent, 5-100",
    },
  },
  fidelity: [{ format: "markdown", drops: ["align", "width", "aspectRatio", "provider", "dir"] }],
  sanitize: { nodes: { embed: sanitizeEmbed } },
  extensions: (ctx) => {
    ctx.services.provide("embeds", createEmbedsApi);
    const parents =
      ctx.options.parents ??
      (ctx.env.document?.defaultView?.location.hostname
        ? [ctx.env.document.defaultView.location.hostname]
        : []);
    const eCtx: EmbedContext = {
      parents,
      allowHosts: ctx.options.allowHosts,
      noCookie: ctx.options.noCookie,
    };
    const labels: EmbedLabels = {
      loading: ctx.t.t("embed.loading"),
      offline: ctx.t.t("embed.offline"),
      failed: ctx.t.t("embed.failed"),
      blocked: ctx.t.t("embed.blocked"),
      retry: ctx.t.t("media.retry"),
      open: (site) => ctx.t.t("embed.open", { site }),
    };
    const renderEmbed = (node: ProseNode, HTMLAttributes: Record<string, unknown>): unknown => {
      const url = typeof node.attrs["url"] === "string" ? node.attrs["url"] : null;
      const resolved = url ? resolveEmbed(url, eCtx) : null;
      const ratio =
        resolved?.aspectRatio ??
        (typeof node.attrs["aspectRatio"] === "number" ? node.attrs["aspectRatio"] : 16 / 9);
      const width = typeof node.attrs["width"] === "number" ? node.attrs["width"] : null;
      const framed = resolved && !ctx.options.clickToLoad;
      const frame = framed
        ? ["iframe", frameAttrs(resolved)]
        : card(
            "muharrir-bookmark muharrir-embed__fallback",
            url,
            resolved?.title ?? (url ? hostOf(url) : ""),
            null,
            null,
            null,
            url ? hostOf(url) : "",
          );
      return [
        "figure",
        mergeAttributes(HTMLAttributes, {
          class: "muharrir-figure muharrir-embed",
          ...(url ? { "data-url": url } : {}),
          ...(resolved ? { "data-provider": resolved.provider } : {}),
          ...(typeof node.attrs["align"] === "string" ? { "data-align": node.attrs["align"] } : {}),
          ...(width !== null ? { "data-width": String(width) } : {}),
          "data-ratio": String(ratio),
          style: `--muharrir-media-ratio:${ratio}${width !== null ? `;--muharrir-media-width:${width}%` : ""}`,
        }),
        ["div", { class: "muharrir-media__frame", contenteditable: "false" }, frame],
        ["figcaption", { class: "muharrir-media__caption" }, 0],
      ];
    };
    return [
      KernelNodeBuilder.create({
        name: "embed",
        group: "block",
        content: "inline*",
        isolating: true,
        defining: true,
        draggable: true,
        selectable: true,
        addAttributes() {
          const own = (parse: (el: HTMLElement) => unknown) => ({
            default: null,
            rendered: false,
            parseHTML: parse,
          });
          const num = (el: HTMLElement, n: string): number | null =>
            el.getAttribute(n) ? Number(el.getAttribute(n)) : null;
          return {
            url: own((el) => el.getAttribute("data-url")),
            provider: own((el) => el.getAttribute("data-provider")),
            align: own((el) => el.getAttribute("data-align")),
            width: own((el) => num(el, "data-width")),
            aspectRatio: own((el) => num(el, "data-ratio")),
          };
        },
        parseHTML: () => [
          {
            tag: "figure.muharrir-embed",
            contentElement: (el: Node) =>
              (el as HTMLElement).querySelector<HTMLElement>("figcaption") ??
              (el.ownerDocument ?? globalThis.document).createElement("div"),
          },
        ],
        renderHTML: ({ node, HTMLAttributes }) => renderEmbed(node, HTMLAttributes) as never, // as-ok: DOMOutputSpec
        addNodeView() {
          return ((props: EmbedViewProps) =>
            lazyEmbedView({ render: renderEmbed, labels }, props)) as never; // as-ok: TipTap NodeViewRenderer
        },
        markdownTokenName: "muharrir-embed",
        renderMarkdown: (node) => {
          const url = (node.attrs as Record<string, unknown> | undefined)?.["url"]; // as-ok: our own attrs
          return typeof url === "string" ? `<${url}>` : "";
        },
      }),
    ];
  },
});

/** Bookmark card: a URL with cached title/description/image (fetched by the host's `BookmarkResolver`). */
export const bookmark: FeatureDefinition<"bookmark"> = /* @__PURE__ */ defineFeature({
  id: "bookmark",
  group: "media",
  requires: ["paragraph"],
  nodes: ["bookmark"],
  blockAttrs: { types: ["bookmark"], keys: ["id"] },
  agent: {
    description: "A link card with a cached title, description and image.",
    attrs: {
      url: "http(s) URL",
      title: "page title",
      description: "short description",
      image: "preview image URL",
      favicon: "icon URL",
      siteName: "site name",
    },
  },
  fidelity: [
    {
      format: "markdown",
      drops: ["title", "description", "image", "favicon", "siteName", "fetchedAt"],
    },
  ],
  sanitize: { nodes: { bookmark: sanitizeBookmark } },
  extensions: (ctx) => {
    ctx.services.provide("embeds", createEmbedsApi);
    return [
      KernelNodeBuilder.create({
        name: "bookmark",
        group: "block",
        atom: true,
        draggable: true,
        selectable: true,
        addAttributes() {
          const own = (parse: (el: HTMLElement) => unknown) => ({
            default: null,
            rendered: false,
            parseHTML: parse,
          });
          const data = (n: string) => own((el) => el.getAttribute(`data-${n}`));
          return {
            url: data("url"),
            title: data("title"),
            description: data("description"),
            image: data("image"),
            favicon: data("favicon"),
            siteName: data("site-name"),
            fetchedAt: own((el) =>
              el.getAttribute("data-fetched-at")
                ? Number(el.getAttribute("data-fetched-at"))
                : null,
            ),
          };
        },
        parseHTML: () => [{ tag: "div.muharrir-bookmark-block" }],
        renderHTML: ({ node, HTMLAttributes }) => {
          const a = node.attrs as Record<string, unknown>; // as-ok: our own attrs
          const url = typeof a["url"] === "string" ? a["url"] : null;
          const t = (k: string): string | null =>
            typeof a[k] === "string" ? (a[k] as string) : null; // as-ok: checked
          return [
            "div",
            mergeAttributes(HTMLAttributes, {
              class: "muharrir-bookmark-block",
              ...(url ? { "data-url": url } : {}),
              ...(t("title") ? { "data-title": t("title") } : {}),
              ...(t("description") ? { "data-description": t("description") } : {}),
              ...(t("image") ? { "data-image": t("image") } : {}),
              ...(t("favicon") ? { "data-favicon": t("favicon") } : {}),
              ...(t("siteName") ? { "data-site-name": t("siteName") } : {}),
              ...(typeof a["fetchedAt"] === "number"
                ? { "data-fetched-at": String(a["fetchedAt"]) }
                : {}),
            }),
            card(
              "muharrir-bookmark",
              url,
              t("title") ?? (url ? hostOf(url) : ""),
              t("description"),
              t("image"),
              t("favicon"),
              t("siteName") ?? (url ? hostOf(url) : ""),
            ),
          ] as never; // as-ok: DOMOutputSpec
        },
        markdownTokenName: "muharrir-bookmark",
        renderMarkdown: (node) => {
          const a = node.attrs as Record<string, unknown> | undefined; // as-ok: our own attrs
          const url = a?.["url"];
          return typeof url === "string" ? `<${url}>` : "";
        },
      }),
    ];
  },
});
