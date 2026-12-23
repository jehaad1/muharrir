/** Copying dropped image URLs into the editor's storage (EC-MED-04, `paste.rehostImages`). Loaded on demand. */
const MAX_IMAGES = 20;
const TIMEOUT_MS = 15_000;

/** The files that could be fetched and the URLs that could not (CORS, network, not an image, too many). */
export interface Rehosted {
  readonly files: File[];
  readonly failed: string[];
}

const nameOf = (url: string, mime: string, index: number): string => {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    if (/\.[a-z0-9]{2,5}$/i.test(last)) return last.slice(-120);
  } catch {
    // fall through to a generated name
  }
  return `dropped-${index + 1}.${mime.slice(6).replace("jpeg", "jpg") || "img"}`;
};

/**
 * Fetch image URLs in the browser (no credentials, no referrer) so they can go through the upload pipeline. Every
 * failure is reported in `failed` instead of thrown: the caller falls back to hot-linking.
 */
export async function fetchImages(urls: readonly string[]): Promise<Rehosted> {
  const files: File[] = [];
  const failed: string[] = urls.slice(MAX_IMAGES);
  const doFetch = (globalThis as { fetch?: typeof fetch }).fetch; // as-ok: optional host global
  if (!doFetch) return { files, failed: [...urls] };
  for (const [index, url] of urls.slice(0, MAX_IMAGES).entries()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await doFetch(url, {
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      const mime =
        (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      if (!res.ok || !mime.startsWith("image/")) throw new Error("not an image");
      files.push(new File([await res.arrayBuffer()], nameOf(url, mime, index), { type: mime }));
    } catch {
      failed.push(url);
    } finally {
      clearTimeout(timer);
    }
  }
  return { files, failed };
}
