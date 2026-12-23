import type { CommentsApi, CommentsDeps } from "../comments/api.ts";
import type { EmbedsApi, EmbedsDeps } from "../editor/embeds-api.ts";
import type { createUploadsApi, UploadsDeps } from "../editor/uploads-api.ts";

/** A built engine service and its teardown. */
export interface BuiltService<Api> {
  readonly api: Api;
  dispose(): void;
}

/**
 * Engine services a feature contributes. `createEditor` builds `editor.uploads` / `editor.embeds` / `editor.comments` from the factory the
 * enabled features provided; an editor whose profile has no media (or embed) feature never imports that code and gets
 * an inert service instead (`editor/inert-services.ts`).
 */
export interface ServiceFactories {
  readonly uploads: (deps: UploadsDeps) => ReturnType<typeof createUploadsApi>;
  readonly embeds: (deps: EmbedsDeps) => BuiltService<EmbedsApi>;
  readonly comments: (deps: CommentsDeps) => BuiltService<CommentsApi>;
  /** Builds the plugin that binds upload placeholders to the manager (the media features add it once). */
  readonly uploadsPlugin: typeof import("../features/media/uploads-plugin.ts").uploadsExtension;
}

/** Per-editor registry of the service factories features provided while they were built. */
export interface EditorServices {
  provide<K extends keyof ServiceFactories>(key: K, factory: ServiceFactories[K]): void;
  get<K extends keyof ServiceFactories>(key: K): ServiceFactories[K] | null;
}

/** An empty registry for one editor. */
export function createServices(): EditorServices {
  const factories = new Map<keyof ServiceFactories, ServiceFactories[keyof ServiceFactories]>();
  return {
    provide(key, factory) {
      factories.set(key, factory);
    },
    get<K extends keyof ServiceFactories>(key: K): ServiceFactories[K] | null {
      return (factories.get(key) as ServiceFactories[K] | undefined) ?? null; // as-ok: keyed by `provide`
    },
  };
}
