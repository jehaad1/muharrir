import type { BookmarkResolver } from "../embeds-types.ts";
import type { Emitter } from "../events/emitter.ts";
import type { EventMap } from "../events/types.ts";
import type { Translator } from "../i18n/translator.ts";
import type { Kernel } from "../kernel/index.ts";
import type { Drop } from "../paste/drop-point.ts";
import type { PolicyGuard } from "../policy/policy.ts";
import type { Uploader } from "../uploads/types.ts";
import type { Compiled } from "./compile.ts";
import type { EmbedsApi } from "./embeds-api.ts";
import { inertEmbeds, inertUploads } from "./inert-services.ts";
import type { UploadSettings, UploadsApi } from "./uploads-api.ts";

/** Inputs of {@link createMediaSystems}. */
export interface MediaWiring {
  readonly compiled: Compiled;
  readonly kernel: () => Kernel | null;
  readonly emitter: Emitter<EventMap>;
  readonly policy: PolicyGuard;
  readonly t: Translator;
  readonly canEdit: () => boolean;
  readonly uploader: Uploader | undefined;
  readonly uploads: UploadSettings | undefined;
  readonly bookmarkResolver: BookmarkResolver | undefined;
  readonly embedOptions: () => {
    readonly parents?: readonly string[];
    readonly allowHosts?: readonly string[];
  };
}

/** Everything media: `editor.uploads`, `editor.embeds` and the paste/drop hooks that feed them. */
export interface MediaSystems {
  readonly uploads: UploadsApi;
  readonly embeds: EmbedsApi;
  readonly onFiles: (files: readonly File[], drop?: Drop) => void;
  readonly onUrl: (url: string, from: number, to: number) => void;
  dispose(): void;
}

/** Build the upload and embed/bookmark systems for one editor. */
export function createMediaSystems(w: MediaWiring): MediaSystems {
  const features = new Set(w.compiled.features.keys());
  const buildUploads = w.compiled.services.get("uploads");
  const uploads = buildUploads?.({
    uploader: w.uploader,
    settings: w.uploads,
    kernel: w.kernel,
    bridge: w.compiled.uploads,
    features,
    emitter: w.emitter,
    policy: w.policy,
    t: w.t,
    canEdit: w.canEdit,
    newId: w.compiled.newId,
  });
  const buildEmbeds = w.compiled.services.get("embeds");
  const embeds = buildEmbeds?.({
    kernel: w.kernel,
    features,
    resolver: w.bookmarkResolver,
    sanitizeBookmark: w.compiled.sanitizers.nodes.get("bookmark"),
    emitter: w.emitter,
    canEdit: w.canEdit,
    embedContext: w.embedOptions,
    message: () => w.t.t("bookmark.failed"),
  });
  const uploadsApi = uploads?.api ?? inertUploads();
  return {
    uploads: uploadsApi,
    embeds: embeds?.api ?? inertEmbeds(),
    onFiles: (files, drop) =>
      void uploadsApi.insertFiles(files, drop && uploads ? uploads.place(drop) : undefined),
    onUrl: (url, from, to) =>
      w.emitter.emit("urlPaste", {
        url,
        from,
        to,
        canEmbed: embeds?.api.canEmbed(url) ?? false,
        canBookmark: embeds?.api.canBookmark ?? false,
      }),
    dispose() {
      uploads?.dispose();
      embeds?.dispose();
    },
  };
}
