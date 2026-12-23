import { createUploadsApi } from "../../editor/uploads-api.ts";
import type { Translator } from "../../i18n/translator.ts";
import type { KernelExtension } from "../../kernel/index.ts";
import type { EditorServices } from "../../registry/services.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import {
  MEDIA_DEFAULTS,
  type MediaOptions,
  policyOf,
  sanitizeAudio,
  sanitizeFile,
  sanitizeImage,
  sanitizeVideo,
} from "./attrs.ts";
import type { UploadBridge } from "./bridge.ts";
import { mediaContext } from "./context.ts";
import { type MediaNodeConfig, mediaNode } from "./node.ts";
import { uploadsExtension } from "./uploads-plugin.ts";

export type {
  AudioAttrs,
  FileAttrs,
  ImageAttrs,
  MediaAlign,
  MediaBaseAttrs,
  MediaKind,
  MediaOptions,
  VideoAttrs,
} from "./attrs.ts";

/**
 * The media node plus what goes with it: the upload service and the plugin that binds upload placeholders to the upload
 * manager (decorations, redo restore, abort on delete). The plugin is added once, by whichever media feature is built
 * first; a profile without media never carries any of this code.
 */
function provided(
  ctx: {
    readonly services: EditorServices;
    readonly uploads: UploadBridge;
    readonly t: Translator;
  },
  config: MediaNodeConfig,
): KernelExtension[] {
  const first = ctx.services.get("uploadsPlugin") === null;
  ctx.services.provide("uploads", createUploadsApi);
  ctx.services.provide("uploadsPlugin", uploadsExtension);
  const node = mediaNode(config);
  return first ? [node, uploadsExtension(ctx.uploads, ctx.t)] : [node];
}

const escapeText = (s: string): string => s.replace(/([[\]\\])/g, "\\$1");
const escapeTitle = (s: string): string => s.replace(/(["\\])/g, "\\$1");
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const LOSSY = ["align", "width", "aspectRatio", "uploadId", "dir"] as const;
const SHARED_AGENT = {
  src: "URL (https/http, relative); null while uploading",
  align: "start|center|end|full",
  width: "percent of the column, 5-100",
  aspectRatio: "width / height",
} as const;

/** Image block with an optional rich caption. */
export const image: FeatureDefinition<"image", MediaOptions> = /* @__PURE__ */ defineFeature({
  id: "image",
  selectionContexts: { media: mediaContext },
  group: "media",
  requires: ["paragraph"],
  nodes: ["image"],
  options: MEDIA_DEFAULTS,
  blockAttrs: { types: ["image"], keys: ["id", "dir"] },
  agent: {
    description: "An image with an optional caption (inline content).",
    attrs: { ...SHARED_AGENT, alt: "alternative text", title: "tooltip" },
  },
  fidelity: [
    { format: "markdown", drops: [...LOSSY, "naturalWidth", "naturalHeight", "blurhash"] },
  ],
  sanitize: (ctx) => ({ nodes: { image: (a) => sanitizeImage(a, policyOf(ctx.options, true)) } }),
  extensions: (ctx) =>
    provided(ctx, {
      kind: "image",
      lang: ctx.lang,
      uploads: ctx.uploads,
      labels: { failed: ctx.t.t("media.loadFailed.image"), retry: ctx.t.t("media.retry") },
      requireAlt: ctx.options.requireAlt,
      sanitize: (a) => sanitizeImage(a, policyOf(ctx.options, true)),
      attrs: ["alt", "title", "naturalWidth", "naturalHeight", "blurhash"],
      token: "image",
      parse: [
        { tag: "figure.muharrir-image" },
        {
          tag: "figure",
          filter: (el) => !!el.querySelector("img") && !el.querySelector("video,audio"),
        },
        { tag: "img[src]" },
      ],
      markdown: (node, caption) => {
        const a = node.attrs ?? {};
        const src = str(a["src"]);
        if (src === "") return "";
        const title = str(a["title"]);
        const line = `![${escapeText(str(a["alt"]))}](${src}${title ? ` "${escapeTitle(title)}"` : ""})`;
        const text = caption();
        return text.trim() === "" ? line : `${line}\n\n*${text.trim()}*`;
      },
    }),
});

/** Video block with an optional caption. */
export const video: FeatureDefinition<"video", MediaOptions> = /* @__PURE__ */ defineFeature({
  id: "video",
  selectionContexts: { media: mediaContext },
  group: "media",
  requires: ["paragraph"],
  nodes: ["video"],
  options: MEDIA_DEFAULTS,
  blockAttrs: { types: ["video"], keys: ["id", "dir"] },
  agent: {
    description: "A video with an optional caption.",
    attrs: {
      ...SHARED_AGENT,
      poster: "poster image URL",
      controls: "boolean",
      loop: "boolean",
      muted: "boolean",
      autoplay: "boolean (only with muted)",
    },
  },
  fidelity: [
    { format: "markdown", drops: [...LOSSY, "poster", "controls", "autoplay", "loop", "muted"] },
  ],
  sanitize: (ctx) => ({ nodes: { video: (a) => sanitizeVideo(a, policyOf(ctx.options, false)) } }),
  extensions: (ctx) =>
    provided(ctx, {
      kind: "video",
      lang: ctx.lang,
      uploads: ctx.uploads,
      labels: { failed: ctx.t.t("media.loadFailed.video"), retry: ctx.t.t("media.retry") },
      sanitize: (a) => sanitizeVideo(a, policyOf(ctx.options, false)),
      attrs: ["poster", "controls", "autoplay", "loop", "muted"],
      parse: [
        { tag: "figure.muharrir-video" },
        { tag: "figure", filter: (el) => !!el.querySelector("video") },
        { tag: "video[src]" },
      ],
      markdown: (node, caption) => {
        const src = str(node.attrs?.["src"]);
        return src === "" ? "" : `[${escapeText(caption().trim() || "Video")}](${src})`;
      },
    }),
});

/** Audio block with an optional caption. */
export const audio: FeatureDefinition<"audio", MediaOptions> = /* @__PURE__ */ defineFeature({
  id: "audio",
  selectionContexts: { media: mediaContext },
  group: "media",
  requires: ["paragraph"],
  nodes: ["audio"],
  options: MEDIA_DEFAULTS,
  blockAttrs: { types: ["audio"], keys: ["id", "dir"] },
  agent: {
    description: "An audio clip with an optional caption.",
    attrs: { src: SHARED_AGENT.src, align: SHARED_AGENT.align, title: "accessible title" },
  },
  fidelity: [{ format: "markdown", drops: [...LOSSY, "title"] }],
  sanitize: (ctx) => ({ nodes: { audio: (a) => sanitizeAudio(a, policyOf(ctx.options, false)) } }),
  extensions: (ctx) =>
    provided(ctx, {
      kind: "audio",
      lang: ctx.lang,
      uploads: ctx.uploads,
      labels: {
        failed: ctx.t.t("media.loadFailed"),
        retry: ctx.t.t("media.retry"),
        play: ctx.t.t("media.play"),
        pause: ctx.t.t("media.pause"),
        seek: ctx.t.t("media.seek"),
      },
      sanitize: (a) => sanitizeAudio(a, policyOf(ctx.options, false)),
      attrs: ["title"],
      parse: [
        { tag: "figure.muharrir-audio" },
        { tag: "figure", filter: (el) => !!el.querySelector("audio") },
        { tag: "audio[src]" },
      ],
      markdown: (node, caption) => {
        const src = str(node.attrs?.["src"]);
        return src === ""
          ? ""
          : `[${escapeText(caption().trim() || str(node.attrs?.["title"]) || "Audio")}](${src})`;
      },
    }),
});

/** File attachment (atomic row: name, size, download). */
export const file: FeatureDefinition<"file", MediaOptions> = /* @__PURE__ */ defineFeature({
  id: "file",
  selectionContexts: { media: mediaContext },
  group: "media",
  requires: ["paragraph"],
  nodes: ["file"],
  options: MEDIA_DEFAULTS,
  blockAttrs: { types: ["file"], keys: ["id"] },
  agent: {
    description: "A downloadable file attachment.",
    attrs: { src: SHARED_AGENT.src, name: "display file name", size: "bytes", mime: "MIME type" },
  },
  fidelity: [{ format: "markdown", drops: ["size", "mime", "uploadId"] }],
  sanitize: (ctx) => ({ nodes: { file: (a) => sanitizeFile(a, policyOf(ctx.options, false)) } }),
  extensions: (ctx) =>
    provided(ctx, {
      kind: "file",
      lang: ctx.lang,
      sanitize: (a) => sanitizeFile(a, policyOf(ctx.options, false)),
      attrs: [],
      parse: [{ tag: "div.muharrir-file" }],
      markdown: (node) => {
        const src = str(node.attrs?.["src"]);
        return src === "" ? "" : `[${escapeText(str(node.attrs?.["name"]) || "file")}](${src})`;
      },
    }),
});
