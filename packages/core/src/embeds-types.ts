/** What a host's bookmark resolver returns for a URL (all optional: a bare domain card is a valid answer). */
export interface BookmarkMeta {
  readonly title?: string | null;
  readonly description?: string | null;
  readonly image?: string | null;
  readonly favicon?: string | null;
  readonly siteName?: string | null;
}

/**
 * Host adapter (`docs/internals/api.md §6`): fetch page metadata SERVER-side (browsers cannot, CORS) and answer JSON.
 * Return `null` when there is nothing to show (PDF, image, 404): the card keeps the domain and URL (EC-EMB-08).
 */
export type BookmarkResolver = (
  url: string,
  ctx: { readonly signal: AbortSignal },
) => Promise<BookmarkMeta | null>;
