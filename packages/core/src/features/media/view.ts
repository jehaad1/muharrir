import { type LazyChunk, lazyChunk } from "../../internal/lazy-marks.ts";
import { DOMSerializer, type ProseNode } from "../../kernel/index.ts";
import type { UploadKind } from "../../uploads/types.ts";
import type { AudioPlayer, AudioPlayerLabels } from "./audio-player.ts";
import type { UploadBridge } from "./bridge.ts";
import { drive, isNetworkUrl, type LoadState, shouldDefer } from "./loader.ts";

/** The slice of a TipTap node-view renderer's props the media view needs. */
export interface MediaViewProps {
  readonly node: ProseNode;
  readonly HTMLAttributes: Record<string, unknown>;
  readonly editor: { readonly options: { readonly element?: HTMLElement | null } };
}

/** What PM expects from a node view. */
export interface MediaDomView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement | null;
  update(node: ProseNode): boolean;
  ignoreMutation(mutation: { readonly target: Node; readonly type: string }): boolean;
  stopEvent(event: Event): boolean;
  destroy(): void;
}

/** Inputs of {@link mediaView} supplied by the node definition. */
export interface MediaViewConfig {
  readonly kind: Exclude<UploadKind, "file">;
  readonly uploads: UploadBridge;
  /** The same structure `renderHTML` produces (`deferSrc`: leave `src` off the element until it is signed). */
  readonly render: (
    attrs: Record<string, unknown>,
    html: Record<string, unknown>,
    deferSrc: boolean,
  ) => unknown;
  readonly labels: { readonly failed: string; readonly retry: string } & Partial<AudioPlayerLabels>;
}

/**
 * The audio player's chunk: fetched by the first audio block an editor draws (internal; tests load it up front).
 *
 * @example
 * await audioPlayerChunk.load();
 * @since 1.0.0
 */
export const audioPlayerChunk: LazyChunk<typeof import("./audio-player.ts")> =
  /* @__PURE__ */ lazyChunk(() => import("./audio-player.ts"));

/**
 * The error box's chunk: fetched by the first media that fails to load, never by a document that loads fine
 * (internal; tests load it up front).
 *
 * @example
 * await mediaFailureChunk.load();
 * @since 1.0.0
 */
export const mediaFailureChunk: LazyChunk<typeof import("./failure.ts")> =
  /* @__PURE__ */ lazyChunk(() => import("./failure.ts"));

/** `figure > frame(img|video|audio, error) + figcaption`, with load handling around the element. */
export function mediaView(config: MediaViewConfig, props: MediaViewProps): MediaDomView {
  const doc = props.editor.options.element?.ownerDocument ?? globalThis.document;
  const loader = config.uploads.loader;
  const src = typeof props.node.attrs["src"] === "string" ? props.node.attrs["src"] : null;
  const defer = src !== null && shouldDefer(loader, src);
  const { dom, contentDOM } = DOMSerializer.renderSpec(
    doc,
    config.render(props.node.attrs, props.HTMLAttributes, defer) as never, // as-ok: the DOMOutputSpec renderHTML builds
  );
  const figure = dom as HTMLElement; // as-ok: the spec's root is a <figure>
  const element = figure.querySelector<HTMLImageElement | HTMLMediaElement>("img, video, audio");
  const frame = figure.querySelector<HTMLElement>(".muharrir-media__frame");
  let driver: ReturnType<typeof drive> | null = null;
  const { play, pause, seek } = config.labels;
  let player: AudioPlayer | null = null;
  let disposed = false;
  if (
    config.kind === "audio" &&
    element instanceof HTMLAudioElement &&
    frame &&
    play &&
    pause &&
    seek
  ) {
    const labels = { play, pause, seek };
    const ready = audioPlayerChunk.peek();
    if (ready) {
      player = ready.audioPlayer(doc, element, labels);
      frame.append(player.dom);
    } else {
      // The player's own row holds its place (no native controls flash) until its chunk arrives.
      element.removeAttribute("controls");
      const shell = doc.createElement("div");
      shell.className = "muharrir-player";
      shell.setAttribute("contenteditable", "false");
      frame.append(shell);
      audioPlayerChunk.load().then(
        (m) => {
          if (disposed) return;
          player = m.audioPlayer(doc, element, labels);
          shell.replaceWith(player.dom);
        },
        () => {
          if (disposed) return;
          shell.remove(); // offline: the browser's own controls
          element.setAttribute("controls", "");
        },
      );
    }
  }
  if (element && frame && src !== null && isNetworkUrl(src)) {
    // The error box exists only while the media is broken (and never in a document that loads fine).
    let failure: HTMLElement | null = null;
    let broken = false;
    const showFailure = (): void => {
      if (failure || !broken || disposed) return;
      const m = mediaFailureChunk.peek();
      if (!m) {
        // Its chunk comes with the first failure; still broken when it is here, the box is drawn then.
        mediaFailureChunk.load().then(showFailure, () => undefined);
        return;
      }
      failure = m.failureBox(doc, {
        kind: config.kind,
        name: m.failureName(props.node.attrs, src),
        message: config.labels.failed,
        retry: config.labels.retry,
        onRetry: () => driver?.retry(),
      });
      frame.append(failure);
    };
    const report = (state: LoadState, attempt: number): void => {
      figure.dataset["loadState"] = state;
      if (attempt > 0) figure.dataset["loadAttempt"] = String(attempt);
      else delete figure.dataset["loadAttempt"];
      broken = state === "error";
      if (broken) showFailure();
      else if (failure) {
        failure.remove();
        failure = null;
      }
    };
    driver = drive(loader, { element, kind: config.kind, report }, src, defer);
  }
  let current = props.node;
  return {
    dom: figure,
    contentDOM: contentDOM ?? null,
    update(node) {
      if (!node.sameMarkup(current)) return false; // a changed `src`/size rebuilds the view (and its loader)
      current = node;
      return true;
    },
    // Only the caption is editable content; the loader's state attributes and the error box are ours.
    ignoreMutation: (m) => !(contentDOM?.contains(m.target) ?? false) && m.type !== "selection",
    stopEvent: (event) =>
      event.target instanceof Node &&
      !!frame &&
      (frame.querySelector(".muharrir-media__error")?.contains(event.target) === true ||
        player?.dom.contains(event.target) === true),
    destroy: () => {
      disposed = true;
      driver?.dispose();
      player?.dispose();
    },
  };
}
