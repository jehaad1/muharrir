import type { BookmarkResolver } from "../embeds-types.ts";
import type { Emitter } from "../events/emitter.ts";
import type { EventMap } from "../events/types.ts";
import { insertBlocks } from "../features/behaviors/insert-block.ts";
import { resolveEmbed } from "../features/embed/providers.ts";
import { setAttrs } from "../features/media/attrs.ts";
import { closeHistory, type Kernel } from "../kernel/index.ts";
import type { NodeAttrSanitizer } from "../registry/types.ts";

/** What can be made of a URL. */
export type LinkTarget = "embed" | "bookmark";

/** `editor.embeds`: URL → embed / bookmark conversion and bookmark metadata. */
export interface EmbedsApi {
  /** The URL belongs to an allow-listed provider (and the `embed` feature is on). */
  canEmbed(url: string): boolean;
  readonly canBookmark: boolean;
  /**
   * Replace the paragraph that consists only of the link in `range` with a block (one transaction; undo gives the
   * link back, EC-EMB-11). `false` when the range is not exactly such a paragraph.
   */
  convertLink(range: { readonly from: number; readonly to: number }, target: LinkTarget): boolean;
  /** Ask the UI for a URL, then insert (`urlPrompt` event; headless hosts handle the event themselves). */
  prompt(target: LinkTarget): void;
  /** Insert a block for `url` at the caret. */
  insert(target: LinkTarget, url: string): boolean;
  /** Re-fetch a bookmark's metadata (EC-EMB-08 "Retry"). Resolves `false` on failure. */
  refreshBookmark(pos: number): Promise<boolean>;
}

/** Inputs of {@link createEmbedsApi}. */
export interface EmbedsDeps {
  readonly kernel: () => Kernel | null;
  readonly features: ReadonlySet<string>;
  readonly resolver: BookmarkResolver | undefined;
  readonly sanitizeBookmark: NodeAttrSanitizer | undefined;
  readonly emitter: Emitter<EventMap>;
  readonly canEdit: () => boolean;
  readonly embedContext: () => {
    readonly parents?: readonly string[];
    readonly allowHosts?: readonly string[];
  };
  readonly message: () => string;
}

/** Build `editor.embeds`. Bookmark metadata is fetched through the host's resolver; failures keep the bare card. */
export function createEmbedsApi(deps: EmbedsDeps): { api: EmbedsApi; dispose(): void } {
  const controllers = new Set<AbortController>();
  const hasEmbed = deps.features.has("embed");
  const hasBookmark = deps.features.has("bookmark");

  const fetchInto = async (url: string, find: () => { pos: number } | null): Promise<boolean> => {
    if (!deps.resolver) return false;
    const controller = new AbortController();
    controllers.add(controller);
    try {
      const meta = await deps.resolver(url, { signal: controller.signal });
      const kernel = deps.kernel();
      const at = find();
      if (!kernel || !at) return false;
      const node = kernel.state.doc.nodeAt(at.pos);
      if (node?.type.name !== "bookmark" || node.attrs["url"] !== url) return false;
      const next = (deps.sanitizeBookmark ?? ((a) => a))({
        ...node.attrs,
        title: meta?.title ?? null,
        description: meta?.description ?? null,
        image: meta?.image ?? null,
        favicon: meta?.favicon ?? null,
        siteName: meta?.siteName ?? null,
        fetchedAt: Date.now(),
      });
      const tr = kernel.state.tr;
      setAttrs(tr, at.pos, node.attrs, next);
      // Metadata arriving later is not an undo step of its own.
      kernel.dispatch(tr.setMeta("addToHistory", false));
      return meta !== null;
    } catch {
      if (!controller.signal.aborted)
        deps.emitter.emit("notice", {
          code: "bookmark.failed",
          message: deps.message(),
          level: "info",
        });
      return false;
    } finally {
      controllers.delete(controller);
    }
  };

  /** Locate the bookmark for `url` (positions shift while the request is in flight): first match in the document. */
  const findBookmark = (url: string): { pos: number } | null => {
    const kernel = deps.kernel();
    let found: { pos: number } | null = null;
    kernel?.state.doc.descendants((node, pos) => {
      if (found) return false;
      if (
        node.type.name === "bookmark" &&
        node.attrs["url"] === url &&
        node.attrs["fetchedAt"] === null
      )
        found = { pos };
      return !found && !node.isTextblock;
    });
    return found;
  };

  const blockFor = (kernel: Kernel, target: LinkTarget, url: string) => {
    const type = kernel.state.schema.nodes[target];
    return type?.createAndFill({ url }) ?? null;
  };

  const api: EmbedsApi = {
    canEmbed: (url) => hasEmbed && resolveEmbed(url, deps.embedContext()) !== null,
    canBookmark: hasBookmark,
    convertLink(range, target) {
      const kernel = deps.kernel();
      if (!kernel || !deps.canEdit() || !deps.features.has(target)) return false;
      const { doc } = kernel.state;
      if (range.from < 1 || range.to > doc.content.size) return false;
      const $from = doc.resolve(range.from);
      const para = $from.parent;
      if (
        para.type.name !== "paragraph" ||
        $from.parentOffset !== 0 ||
        para.content.size !== range.to - range.from
      )
        return false;
      const url = para.textContent;
      if (target === "embed" && !api.canEmbed(url)) return false;
      const node = blockFor(kernel, target, url);
      if (!node) return false;
      kernel.dispatch(closeHistory(kernel.state.tr)); // the conversion is its own undo step
      const tr = kernel.state.tr.replaceWith($from.before(), $from.after(), node);
      if (!kernel.dispatch(tr)) return false;
      if (target === "bookmark") void fetchInto(url, () => findBookmark(url));
      return true;
    },
    prompt: (target) => deps.emitter.emit("urlPrompt", { target }),
    insert(target, url) {
      const kernel = deps.kernel();
      if (!kernel || !deps.canEdit() || !deps.features.has(target)) return false;
      if (target === "embed" && !api.canEmbed(url)) return false;
      const node = blockFor(kernel, target, url);
      if (!node) return false;
      kernel.dispatch(closeHistory(kernel.state.tr));
      const ok = insertBlocks([node])(kernel.state, (tr) => {
        kernel.dispatch(tr);
      });
      if (ok && target === "bookmark") void fetchInto(url, () => findBookmark(url));
      return ok;
    },
    async refreshBookmark(pos) {
      const kernel = deps.kernel();
      const node = kernel?.state.doc.nodeAt(pos);
      const url = node?.type.name === "bookmark" ? node.attrs["url"] : null;
      if (typeof url !== "string") return false;
      return fetchInto(url, () => {
        const k = deps.kernel();
        return k?.state.doc.nodeAt(pos)?.attrs["url"] === url ? { pos } : findBookmark(url);
      });
    },
  };
  return {
    api,
    dispose() {
      for (const c of controllers) c.abort();
      controllers.clear();
    },
  };
}
