import type { UploadKind } from "../../uploads/types.ts";

/** What an editor's media loader may do (installed by the uploads API; shared by every media view of one editor). */
export interface MediaLoader {
  /** Signed-GET resolver of the host's uploader (private buckets, EC-MED-19). */
  resolveUrl:
    | ((
        src: string,
        ctx: { readonly kind: UploadKind },
      ) => Promise<string | { readonly url: string; readonly expiresAt?: number }>)
    | null;
  /** Delays (ms) between load retries (EC-MED-18); the sum is the time before the broken state is shown. */
  retryDelays: readonly number[];
  /** Resolved URLs per `src`, so recreating a view (a resize drag) does not sign again. */
  readonly cache: Map<string, { readonly url: string; readonly expiresAt: number | null }>;
  /** A media element gave up loading (after every retry). */
  onFailed: ((kind: UploadKind, src: string) => void) | null;
  now: () => number;
}

/** About 8 s in total, then the broken state (EC-MED-18). */
export const DEFAULT_RETRY_DELAYS: readonly number[] = [250, 500, 1000, 2000, 4000];
/** Refresh a signed URL this long before it expires. */
const REFRESH_SKEW_MS = 30_000;
const MIN_FRESH_MS = 10_000;

/** A fresh loader (no resolver, default retries). */
export const createMediaLoader = (): MediaLoader => ({
  resolveUrl: null,
  retryDelays: DEFAULT_RETRY_DELAYS,
  cache: new Map(),
  onFailed: null,
  now: () => Date.now(),
});

/** The state a media view reports (`data-load-state` on the figure). */
export type LoadState = "loading" | "ready" | "retrying" | "error";

/** Handles the view needs. */
export interface LoaderView {
  /** The `<img>` / `<video>` / `<audio>` element. */
  readonly element: HTMLMediaElement | HTMLImageElement;
  readonly kind: UploadKind;
  /** Called on every state change (the view mirrors it into the DOM). */
  readonly report: (state: LoadState, attempt: number) => void;
}

const SIGNED = /[?&](?:x-amz-signature|signature|sig|token|se|expires)=/i;

/** A cache-busting variant of a URL (never for signed URLs: those are re-resolved instead). */
export function retryUrl(url: string, attempt: number): string {
  if (SIGNED.test(url)) return `${url.split("#")[0]}#muharrir-retry-${attempt}`;
  const [base = "", hash] = url.split("#", 2);
  const joined = `${base}${base.includes("?") ? "&" : "?"}muharrir-retry=${attempt}`;
  return hash === undefined ? joined : `${joined}#${hash}`;
}

/** Should the view leave `src` off the element until the host's resolver has signed it? */
export const shouldDefer = (loader: MediaLoader, src: string): boolean =>
  loader.resolveUrl !== null && isNetworkUrl(src);

/** Is this URL one the network serves (not `data:`/`blob:`, which cannot be retried or signed)? */
export const isNetworkUrl = (src: string): boolean => !/^(?:data|blob):/i.test(src);

/**
 * Drive one media element's loading: resolve a signed URL first when the host has a resolver, refresh it before it
 * expires or when the element fails, retry a failed load with backoff (a CDN that is not consistent yet), and give
 * up with a reported error. Returns a `retry()` that starts over (the user's "Retry" button) and a `dispose()`.
 */
export function drive(
  loader: MediaLoader,
  view: LoaderView,
  src: string,
  deferSrc: boolean,
): { readonly retry: () => void; readonly dispose: () => void } {
  const el = view.element;
  let manual = 0;
  let attempt = 0;
  let refreshed = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const apply = (url: string): void => {
    el.setAttribute("src", url);
  };
  const schedule = (fn: () => void, ms: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!disposed) fn();
    }, ms);
  };
  const fail = (): void => {
    view.report("error", attempt);
    loader.onFailed?.(view.kind, src);
  };
  const retry = (): void => {
    const delay = loader.retryDelays[attempt];
    if (delay === undefined) {
      fail();
      return;
    }
    attempt += 1;
    view.report("retrying", attempt);
    schedule(() => {
      if (!deferSrc) return apply(retryUrl(src, attempt));
      loader.cache.delete(src); // a failing signed URL must not come back from the cache
      return resolve();
    }, delay);
  };

  const fresh = (entry: { expiresAt: number | null } | undefined): boolean =>
    entry !== undefined &&
    (entry.expiresAt === null || entry.expiresAt - loader.now() > MIN_FRESH_MS);

  function resolve(): void {
    const resolver = loader.resolveUrl;
    if (!resolver) {
      apply(src);
      return;
    }
    const hit = loader.cache.get(src);
    if (fresh(hit) && hit) {
      apply(hit.url);
      plan(hit.expiresAt);
      return;
    }
    view.report("loading", attempt);
    resolver(src, { kind: view.kind }).then(
      (out) => {
        if (disposed) return;
        const { url, expiresAt = null } =
          typeof out === "string" ? { url: out, expiresAt: null } : out;
        loader.cache.set(src, { url, expiresAt });
        apply(url);
        plan(expiresAt);
      },
      () => {
        if (!disposed) retry();
      },
    );
  }

  /** Swap in a fresh signed URL shortly before the current one expires (images only: no playback to interrupt). */
  function plan(expiresAt: number | null): void {
    clearTimeout(refreshTimer);
    if (expiresAt === null || view.kind !== "image" || !loader.resolveUrl) return;
    const wait = Math.max(1000, expiresAt - loader.now() - REFRESH_SKEW_MS);
    refreshTimer = setTimeout(() => {
      loader.cache.delete(src);
      const resolver = loader.resolveUrl;
      if (disposed || !resolver) return;
      void resolver(src, { kind: view.kind }).then(
        (out) => {
          if (disposed) return;
          const next = typeof out === "string" ? { url: out, expiresAt: null } : out;
          const probe = new (el.ownerDocument.defaultView?.Image ?? Image)();
          probe.onload = () => {
            if (disposed) return;
            loader.cache.set(src, { url: next.url, expiresAt: next.expiresAt ?? null });
            apply(next.url);
            plan(next.expiresAt ?? null);
          };
          probe.src = next.url;
        },
        () => undefined,
      );
    }, wait);
  }

  const onError = (): void => {
    if (disposed || !isNetworkUrl(src)) return;
    if (loader.resolveUrl && !refreshed) {
      // The signed URL may simply have expired: sign again once before treating it as a failure.
      refreshed = true;
      loader.cache.delete(src);
      resolve();
      return;
    }
    retry();
  };
  const onLoaded = (): void => {
    if (disposed) return;
    attempt = 0;
    view.report("ready", 0);
  };
  el.addEventListener("error", onError);
  el.addEventListener("load", onLoaded);
  el.addEventListener("loadeddata", onLoaded);
  if (deferSrc) resolve();
  else view.report("loading", 0);

  return {
    retry() {
      attempt = 0;
      refreshed = false;
      view.report("loading", 0);
      if (deferSrc) {
        loader.cache.delete(src);
        resolve();
      } else apply(retryUrl(src, 1000 + ++manual));
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(refreshTimer);
      el.removeEventListener("error", onError);
      el.removeEventListener("load", onLoaded);
      el.removeEventListener("loadeddata", onLoaded);
    },
  };
}
