import { detectDir } from "../../i18n/direction.ts";
import {
  type CommandProps,
  KernelNodeBuilder,
  type MarkdownParseHelpers,
  type MarkdownToken,
  mergeAttributes,
} from "../../kernel/index.ts";
import { formatBytes } from "../../uploads/format-bytes.ts";
import { type MediaKind, setAttrs } from "./attrs.ts";
import type { AudioPlayerLabels } from "./audio-player.ts";
import type { UploadBridge } from "./bridge.ts";
import { type MediaViewProps, mediaView } from "./view.ts";

type Attrs = Record<string, unknown>;
type DomSpec = readonly unknown[] | string;

const num = (el: Element | null, name: string): number | null => {
  const raw = el?.getAttribute(name);
  return raw === null || raw === undefined || raw === "" ? null : Number(raw);
};

/** Attribute definitions: parsed from `data-*` (figure) and the inner element, rendered by `renderHTML` itself. */
function attributeSpecs(kind: MediaKind, extra: readonly string[]): Record<string, unknown> {
  const specs: Record<string, unknown> = {};
  const own = (name: string, parse: (el: HTMLElement) => unknown): void => {
    specs[name] = { default: null, rendered: false, parseHTML: parse };
  };
  const tag = kind === "file" ? "a" : kind === "image" ? "img" : kind;
  const inner = (el: HTMLElement): Element | null => (el.matches(tag) ? el : el.querySelector(tag));
  own("src", (el) =>
    kind === "file"
      ? (inner(el)?.getAttribute("href") ?? el.getAttribute("data-src"))
      : (inner(el)?.getAttribute("src") ?? el.getAttribute("data-src")),
  );
  own("align", (el) => el.getAttribute("data-align"));
  own("width", (el) => num(el, "data-width"));
  own("aspectRatio", (el) => num(el, "data-ratio"));
  own("uploadId", () => null); // never travels through HTML: a pasted copy of a placeholder is an orphan
  for (const name of extra)
    own(name, (el) => inner(el)?.getAttribute(name) ?? el.getAttribute(`data-${name}`));
  return specs;
}

/** Everything `renderHTML` needs from the node. */
export interface MediaRender {
  readonly attrs: Attrs;
  readonly HTMLAttributes: Attrs;
}

/** `style` custom properties for width / aspect ratio (numbers are validated by the sanitizer). */
function figureStyle(attrs: Attrs): string {
  const parts: string[] = [];
  if (typeof attrs["width"] === "number") parts.push(`--muharrir-media-width:${attrs["width"]}%`);
  if (typeof attrs["aspectRatio"] === "number")
    parts.push(`--muharrir-media-ratio:${attrs["aspectRatio"]}`);
  return parts.join(";");
}

/** The media element inside the frame (`null` while there is no `src`). */
function mediaElement(kind: MediaKind, attrs: Attrs, deferSrc: boolean): DomSpec | null {
  const src = attrs["src"];
  if (typeof src !== "string") return null;
  const shown = deferSrc ? {} : { src };
  const flag = (name: string): Attrs => (attrs[name] === true ? { [name]: "" } : {});
  if (kind === "image")
    return [
      "img",
      {
        ...shown,
        alt: typeof attrs["alt"] === "string" ? attrs["alt"] : "",
        ...(typeof attrs["title"] === "string" ? { title: attrs["title"] } : {}),
        loading: "lazy",
        decoding: "async",
        ...(typeof attrs["naturalWidth"] === "number"
          ? { width: String(attrs["naturalWidth"]) }
          : {}),
        ...(typeof attrs["naturalHeight"] === "number"
          ? { height: String(attrs["naturalHeight"]) }
          : {}),
      },
    ];
  if (kind === "video")
    return [
      "video",
      {
        ...shown,
        preload: "metadata",
        playsinline: "",
        ...(typeof attrs["poster"] === "string" ? { poster: attrs["poster"] } : {}),
        ...(attrs["controls"] === false ? {} : { controls: "" }),
        ...flag("loop"),
        ...flag("muted"),
        ...(attrs["autoplay"] === true && attrs["muted"] === true ? { autoplay: "" } : {}),
      },
    ];
  return ["audio", { ...shown, controls: "", preload: "none" }];
}

/** `figure > frame + figcaption` for image/video/audio. */
function renderFigure(
  kind: MediaKind,
  { attrs, HTMLAttributes }: MediaRender,
  deferSrc = false,
): DomSpec {
  const style = figureStyle(attrs);
  const element = mediaElement(kind, attrs, deferSrc);
  const state = typeof attrs["uploadId"] === "string" ? { "data-upload": "" } : {};
  return [
    "figure",
    mergeAttributes(HTMLAttributes, {
      class: `muharrir-figure muharrir-${kind}`,
      ...(typeof attrs["align"] === "string" ? { "data-align": attrs["align"] } : {}),
      ...(typeof attrs["width"] === "number" ? { "data-width": String(attrs["width"]) } : {}),
      ...(typeof attrs["aspectRatio"] === "number"
        ? { "data-ratio": String(attrs["aspectRatio"]) }
        : {}),
      ...(style ? { style } : {}),
      ...state,
    }),
    [
      "div",
      { class: "muharrir-media__frame", contenteditable: "false" },
      ...(element ? [element] : []),
    ],
    ["figcaption", { class: "muharrir-media__caption" }, 0],
  ];
}

/** An extension worth keeping in sight: a dot and up to eight letters or digits at the end of a longer name. */
const EXTENSION = /^(.+?)(\.[\p{L}\p{N}]{1,8})$/u;

/**
 * A file name as two runs: the part that gives way to the ellipsis on a narrow screen, and the extension that stays
 * (`Syllabus fall 20….pdf`, never `Syllabus fall 2026…`).
 */
function nameParts(name: string): DomSpec[] {
  const m = EXTENSION.exec(name);
  const base = m?.[1];
  const ext = m?.[2];
  if (base === undefined || ext === undefined)
    return [["span", { class: "muharrir-file__base" }, name]];
  return [
    ["span", { class: "muharrir-file__base" }, base],
    ["span", { class: "muharrir-file__ext" }, ext],
  ];
}

/** Human-readable size for the attachment row (always bytes in attrs; formatting is the view's job). */
function renderFile({ attrs, HTMLAttributes }: MediaRender, lang: string): DomSpec {
  const name = typeof attrs["name"] === "string" && attrs["name"] !== "" ? attrs["name"] : "file";
  const src = attrs["src"];
  const uploading = typeof attrs["uploadId"] === "string";
  return [
    "div",
    mergeAttributes(HTMLAttributes, {
      class: "muharrir-file",
      ...(typeof src === "string" ? { "data-src": src } : {}),
      ...(uploading ? { "data-upload": "" } : {}),
      ...(typeof attrs["size"] === "number" ? { "data-size": String(attrs["size"]) } : {}),
      ...(typeof attrs["mime"] === "string" ? { "data-mime": attrs["mime"] } : {}),
      "data-name": name,
    }),
    [
      "a",
      {
        class: "muharrir-file__link",
        // A name reads in its own direction, so a long one keeps its beginning and loses its end in either page. Set
        // from the name itself rather than `dir="auto"`, whose late resolution leaves `:dir()` styles stale in Chromium.
        dir: detectDir(name) ?? "auto",
        // The name may be cut on a narrow page: the whole of it stays in the tooltip and for screen readers.
        title: name,
        "aria-label": name,
        ...(typeof src === "string"
          ? { href: src, download: name, rel: "noopener noreferrer nofollow" }
          : {}),
      },
      ...nameParts(name),
    ],
    ...(typeof attrs["size"] === "number"
      ? [["span", { class: "muharrir-file__size" }, formatBytes(attrs["size"], lang)]]
      : []),
  ];
}

/** Options for {@link mediaNode}. */
export interface MediaNodeConfig {
  readonly kind: MediaKind;
  /** Locale for formatting (file sizes). */
  readonly lang: string;
  /** Attribute sanitizer applied by the `update*` command (commands bypass the load-time sanitizer). */
  readonly sanitize: (attrs: Readonly<Record<string, unknown>>) => Record<string, unknown>;
  /** Extra attribute names read from the inner element / `data-*` (rendered by the view itself). */
  readonly attrs: readonly string[];
  readonly markdown: (
    node: { attrs?: Attrs; content?: unknown[] },
    renderCaption: () => string,
  ) => string;
  /** Read attributes from a foreign element matched by `selector` (`null` rejects the match). */
  readonly parse: readonly {
    readonly tag: string;
    readonly filter?: (el: HTMLElement) => boolean;
  }[];
  /** Markdown token (inline `image`) that produces this node, when the kind has one. */
  readonly token?: string;
  /** The editor's upload bridge: image/video/audio get a node view that resolves signed URLs and retries loads. */
  readonly uploads?: UploadBridge;
  /** Texts of the load-error box (`media.loadFailed`, `media.retry`). */
  readonly labels?: {
    readonly failed: string;
    readonly retry: string;
  } & Partial<AudioPlayerLabels>;
  /** Alternative text is mandatory (`MediaOptions.requireAlt`); surfaces as `spec.muharrirRequireAlt`. */
  readonly requireAlt?: boolean;
}

/** Build a media node (figure-like with a caption, or the atomic file row). */
export function mediaNode(config: MediaNodeConfig): ReturnType<typeof KernelNodeBuilder.create> {
  const { kind } = config;
  const isFile = kind === "file";
  const nodeView =
    config.uploads && config.labels && !isFile
      ? { uploads: config.uploads, labels: config.labels }
      : null;
  return KernelNodeBuilder.create({
    name: kind,
    group: "block",
    ...(isFile ? { atom: true } : { content: "inline*", isolating: true, defining: true }),
    draggable: true,
    selectable: true,
    // `extendNodeSchema` runs for EVERY node type: scope the flag to this one.
    extendNodeSchema: (extension: { name: string }): Record<string, unknown> =>
      extension.name === kind && config.requireAlt === true ? { muharrirRequireAlt: true } : {},
    ...(nodeView
      ? {
          addNodeView() {
            const { uploads, labels } = nodeView;
            return ((props: MediaViewProps) =>
              mediaView(
                {
                  kind: kind as Exclude<MediaKind, "file">, // as-ok: files have no node view
                  uploads,
                  labels,
                  render: (attrs, html, defer) =>
                    renderFigure(
                      kind,
                      { attrs: attrs as Attrs, HTMLAttributes: html as Attrs },
                      defer,
                    ), // as-ok: attrs of our own node
                },
                props,
              )) as never; // as-ok: TipTap NodeViewRenderer
          },
        }
      : {}),
    addCommands() {
      return {
        [`update${kind[0]?.toUpperCase()}${kind.slice(1)}`]:
          (args: { pos: number; attrs: Readonly<Record<string, unknown>> }) =>
          ({ state, dispatch }: CommandProps): boolean => {
            const node = state.doc.nodeAt(args.pos);
            if (node?.type.name !== kind) return false;
            const next = config.sanitize({ ...node.attrs, ...args.attrs });
            if (dispatch) {
              const tr = state.tr;
              setAttrs(tr, args.pos, node.attrs, next);
              dispatch(tr);
            }
            return true;
          },
      };
    },
    addAttributes() {
      const specs = attributeSpecs(kind, config.attrs);
      if (isFile) {
        specs["name"] = {
          default: "",
          rendered: false,
          parseHTML: (el: HTMLElement) => el.getAttribute("data-name") ?? el.textContent ?? "",
        };
        specs["size"] = {
          default: null,
          rendered: false,
          parseHTML: (el: HTMLElement) => num(el, "data-size"),
        };
        specs["mime"] = {
          default: null,
          rendered: false,
          parseHTML: (el: HTMLElement) => el.getAttribute("data-mime"),
        };
      }
      return specs;
    },
    parseHTML: () =>
      config.parse.map((rule) => ({
        tag: rule.tag,
        ...(isFile
          ? {}
          : {
              // Foreign markup may lack the caption: never return `null` (PM crashes), use a detached element.
              contentElement: (el: Node) =>
                (el as HTMLElement).querySelector<HTMLElement>("figcaption") ??
                (el.ownerDocument ?? globalThis.document).createElement("div"),
            }),
        getAttrs: (el: Node | string) =>
          typeof el !== "string" && (rule.filter?.(el as HTMLElement) ?? true) ? {} : false,
      })),
    renderHTML: ({ node, HTMLAttributes }) => {
      const props: MediaRender = {
        attrs: node.attrs as Attrs,
        HTMLAttributes: HTMLAttributes as Attrs,
      }; // as-ok: attrs of our own node
      return (isFile ? renderFile(props, config.lang) : renderFigure(kind, props)) as never; // as-ok: DOMOutputSpec
    },
    markdownTokenName: config.token ?? `muharrir-${kind}`,
    ...(config.token
      ? {
          parseMarkdown: (token: MarkdownToken, helpers: MarkdownParseHelpers) =>
            helpers.createNode(kind, {
              src: typeof token["href"] === "string" ? token["href"] : null,
              alt: token.text || null,
              title: typeof token["title"] === "string" ? token["title"] : null,
            }),
        }
      : {}),
    renderMarkdown: (node, h) =>
      config.markdown(node as { attrs?: Attrs; content?: unknown[] }, () =>
        h.renderChildren((node.content ?? []) as never, ""),
      ),
  });
}
