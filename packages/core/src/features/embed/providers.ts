/** An embeddable resource resolved from a pasted URL. */
export interface EmbedSpec {
  readonly provider: string;
  /** The `src` of the iframe (always `https:`). */
  readonly src: string;
  /** Width / height of the frame. */
  readonly aspectRatio: number;
  readonly title: string;
  /** `allow` attribute: only what the provider needs. */
  readonly allow: string;
}

/** Context for URL → embed resolution. */
export interface EmbedContext {
  /** Hosts allowed as Twitch `parent`s (`location.hostname` of the page; several for multi-origin hosts). */
  readonly parents?: readonly string[];
  readonly theme?: "light" | "dark";
  /** Additional hosts whose HTTPS pages may be framed as-is (the allow-list for generic iframes). */
  readonly allowHosts?: readonly string[];
  /** Frame YouTube from `youtube-nocookie.com` (YouTube's privacy-enhanced mode), whatever address was pasted. */
  readonly noCookie?: boolean;
}

const MEDIA_ALLOW = "accelerometer; encrypted-media; picture-in-picture; fullscreen";
const VIDEO = 16 / 9;

const host = (u: URL): string =>
  u.hostname.toLowerCase().replace(/^(www|m|mobile|open|player)\./, "");
const seg = (u: URL): string[] => u.pathname.split("/").filter(Boolean);
const seconds = (raw: string | null): number | null => {
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  return m && (m[1] || m[2] || m[3])
    ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
    : null;
};
const spec = (
  provider: string,
  src: string,
  aspectRatio: number,
  title: string,
  allow = MEDIA_ALLOW,
): EmbedSpec => ({
  provider,
  src,
  aspectRatio,
  title,
  allow,
});
const ID = /^[\w-]{1,64}$/;

type Resolver = (u: URL, ctx: EmbedContext) => EmbedSpec | null;

function youtube(u: URL, ctx: EmbedContext): EmbedSpec | null {
  const h = host(u);
  const parts = seg(u);
  let id: string | null = null;
  if (h === "youtu.be") id = parts[0] ?? null;
  else if (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live" || parts[0] === "v")
    id = parts[1] ?? null;
  else if (parts[0] === "watch") id = u.searchParams.get("v");
  const list = u.searchParams.get("list");
  const start = seconds(u.searchParams.get("t") ?? u.searchParams.get("start"));
  const base =
    ctx.noCookie || h === "youtube-nocookie.com"
      ? "https://www.youtube-nocookie.com"
      : "https://www.youtube.com";
  if (parts[0] === "playlist" && list && ID.test(list))
    return spec("youtube", `${base}/embed/videoseries?list=${list}`, VIDEO, "YouTube playlist");
  if (!id || !ID.test(id)) return null;
  const q = new URLSearchParams();
  if (start !== null) q.set("start", String(start));
  if (list && ID.test(list)) q.set("list", list);
  const tail = q.size > 0 ? `?${q}` : "";
  return spec(
    "youtube",
    `${base}/embed/${id}${tail}`,
    parts[0] === "shorts" ? 9 / 16 : VIDEO,
    "YouTube video",
  );
}

function vimeo(u: URL): EmbedSpec | null {
  const parts = seg(u);
  const idAt = parts.findIndex((p) => /^\d{5,}$/.test(p));
  if (idAt < 0) return null;
  const id = parts[idAt] as string; // as-ok: found by findIndex
  const hash =
    parts[idAt + 1] && /^[a-f0-9]{6,}$/i.test(parts[idAt + 1] as string)
      ? parts[idAt + 1]
      : u.searchParams.get("h"); // as-ok: checked above
  const q = new URLSearchParams();
  if (hash && /^[a-f0-9]{6,}$/i.test(hash)) q.set("h", hash);
  return spec(
    "vimeo",
    `https://player.vimeo.com/video/${id}${q.size > 0 ? `?${q}` : ""}`,
    VIDEO,
    "Vimeo video",
  );
}

function loom(u: URL): EmbedSpec | null {
  const [kind, id] = seg(u);
  return (kind === "share" || kind === "embed") && id && ID.test(id)
    ? spec("loom", `https://www.loom.com/embed/${id}`, VIDEO, "Loom video")
    : null;
}

function figma(u: URL): EmbedSpec | null {
  const [kind] = seg(u);
  if (!["file", "proto", "design", "board", "slides", "deck"].includes(kind ?? "")) return null;
  return spec(
    "figma",
    `https://www.figma.com/embed?embed_host=muharrir&url=${encodeURIComponent(u.toString())}`,
    4 / 3,
    "Figma",
    "fullscreen",
  );
}

function spotify(u: URL, ctx: EmbedContext): EmbedSpec | null {
  const parts = seg(u).filter((p) => !/^intl-/.test(p));
  const [kind, id] = parts;
  if (
    !kind ||
    !id ||
    !ID.test(id) ||
    !["track", "album", "playlist", "episode", "show", "artist"].includes(kind)
  )
    return null;
  const compact = kind === "track" || kind === "episode";
  const theme = ctx.theme === "dark" ? "?theme=0" : "";
  return spec(
    "spotify",
    `https://open.spotify.com/embed/${kind}/${id}${theme}`,
    compact ? 352 / 152 : 352 / 380,
    "Spotify",
    "encrypted-media; clipboard-write",
  );
}

function soundcloud(u: URL): EmbedSpec | null {
  if (seg(u).length < 2) return null;
  return spec(
    "soundcloud",
    `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com${u.pathname}`)}`,
    16 / 5,
    "SoundCloud",
    "autoplay",
  );
}

function twitch(u: URL, ctx: EmbedContext): EmbedSpec | null {
  const parents = (ctx.parents ?? []).filter((p) => /^[a-z0-9.-]+$/i.test(p));
  if (parents.length === 0) return null; // Twitch refuses to load without `parent` (EC-EMB-02)
  const q = parents.map((p) => `parent=${encodeURIComponent(p)}`).join("&");
  const h = host(u);
  const parts = seg(u);
  if (h === "clips.twitch.tv" && parts[0] && ID.test(parts[0]))
    return spec(
      "twitch",
      `https://clips.twitch.tv/embed?clip=${parts[0]}&${q}`,
      VIDEO,
      "Twitch clip",
    );
  if (parts[0] === "videos" && parts[1] && /^\d+$/.test(parts[1]))
    return spec(
      "twitch",
      `https://player.twitch.tv/?video=${parts[1]}&${q}`,
      VIDEO,
      "Twitch video",
    );
  if (parts[0] && ID.test(parts[0]) && parts.length === 1)
    return spec(
      "twitch",
      `https://player.twitch.tv/?channel=${parts[0]}&${q}`,
      VIDEO,
      "Twitch channel",
    );
  return null;
}

function codepen(u: URL): EmbedSpec | null {
  const parts = seg(u);
  const at = parts.findIndex(
    (p) => p === "pen" || p === "full" || p === "details" || p === "embed",
  );
  const user = parts[0];
  const id = parts[at + 1];
  if (at < 1 || !user || !id || !ID.test(user) || !ID.test(id)) return null;
  return spec(
    "codepen",
    `https://codepen.io/${user}/embed/${id}?default-tab=result`,
    16 / 10,
    "CodePen",
    "fullscreen",
  );
}

function googleMaps(u: URL): EmbedSpec | null {
  const q = u.searchParams.get("q") ?? u.searchParams.get("query");
  const place = /\/place\/([^/]+)/.exec(u.pathname)?.[1];
  const query = q ?? (place ? decodeURIComponent(place.replace(/\+/g, " ")) : null);
  if (!query || query.length > 200) return null;
  return spec(
    "google-maps",
    // `maps.google.com` answers with a redirect to `www.google.com/maps`; framing that address directly keeps the
    // frame on one host (a page policy then names one source, `https://www.google.com/maps`).
    `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed`,
    4 / 3,
    "Google Maps",
    "fullscreen",
  );
}

function googleDocs(u: URL): EmbedSpec | null {
  const m = /^\/(document|spreadsheets|presentation|forms)\/d\/(?:e\/)?([\w-]+)/.exec(u.pathname);
  if (!m?.[1] || !m[2]) return null;
  const kind = m[1];
  const src = `https://docs.google.com/${kind}/d/${m[2]}/${kind === "presentation" ? "embed" : "preview"}`;
  return spec(
    `google-${kind}`,
    src,
    kind === "presentation" ? VIDEO : 4 / 3,
    "Google Docs",
    "fullscreen",
  );
}

function miro(u: URL): EmbedSpec | null {
  const m = /^\/app\/(?:board|live-embed)\/([\w=-]+)/.exec(u.pathname);
  return m?.[1]
    ? spec("miro", `https://miro.com/app/live-embed/${m[1]}/`, VIDEO, "Miro board", "fullscreen")
    : null;
}

// module-state-ok: immutable provider table (host → resolver, and the frame sources its iframes load from)
const PROVIDERS: readonly {
  readonly hosts: readonly string[];
  readonly resolve: Resolver;
  /** Every CSP source an iframe this provider resolves to may load from (`embedFrameSources`). */
  readonly frames: readonly string[];
}[] = [
  {
    hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
    resolve: youtube,
    frames: ["https://www.youtube.com", "https://www.youtube-nocookie.com"],
  },
  {
    hosts: ["vimeo.com", "player.vimeo.com"],
    resolve: vimeo,
    frames: ["https://player.vimeo.com"],
  },
  { hosts: ["loom.com"], resolve: loom, frames: ["https://www.loom.com"] },
  { hosts: ["figma.com"], resolve: figma, frames: ["https://www.figma.com"] },
  { hosts: ["spotify.com"], resolve: spotify, frames: ["https://open.spotify.com"] },
  { hosts: ["soundcloud.com"], resolve: soundcloud, frames: ["https://w.soundcloud.com"] },
  {
    hosts: ["twitch.tv", "clips.twitch.tv"],
    resolve: twitch,
    frames: ["https://player.twitch.tv", "https://clips.twitch.tv"],
  },
  { hosts: ["codepen.io"], resolve: codepen, frames: ["https://codepen.io"] },
  {
    hosts: ["google.com", "maps.google.com"],
    resolve: (u) => (u.pathname.startsWith("/maps") ? googleMaps(u) : null),
    frames: ["https://www.google.com/maps"],
  },
  { hosts: ["docs.google.com"], resolve: googleDocs, frames: ["https://docs.google.com"] },
  { hosts: ["miro.com"], resolve: miro, frames: ["https://miro.com"] },
];

/** Providers Muharrir knows (for documentation and the `embed` option allow-list UI). */
export const EMBED_PROVIDER_HOSTS: readonly string[] = PROVIDERS.flatMap((p) => p.hosts);

/**
 * The sources a page's `frame-src` must allow for every embed Muharrir can draw, and no others: one per origin an
 * iframe's `src` can point at, plus the explicit `allowHosts`. With `noCookie`, YouTube frames only from
 * `youtube-nocookie.com`. A host's policy built from this list cannot drift from the provider table.
 * @example
 * ```tsx
 * import { embedFrameSources } from "@muharrir/core";
 *
 * const csp = `frame-src ${embedFrameSources().join(" ")}`;
 * ```
 */
export function embedFrameSources(
  ctx: Pick<EmbedContext, "noCookie" | "allowHosts"> = {},
): readonly string[] {
  const out = PROVIDERS.flatMap((p) => p.frames).filter(
    (s) => !(ctx.noCookie && s === "https://www.youtube.com"),
  );
  for (const h of ctx.allowHosts ?? []) out.push(`https://${h.toLowerCase()}`);
  return [...new Set(out)];
}

/**
 * Resolve a URL to an iframe spec (`docs/internals/edge-cases.md EC-EMB-01..03`). Only `https:` pages are framed, only known providers
 * (plus the explicit `allowHosts`), and every id/parameter is validated before it is placed in the iframe URL.
 * `null` means "do not frame this" — callers fall back to a bookmark card or a link.
 */
export function resolveEmbed(raw: string, ctx: EmbedContext = {}): EmbedSpec | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const h = url.hostname.toLowerCase();
  const bare = h.replace(/^(www|m|mobile|open|player|maps)\./, "");
  const provider = PROVIDERS.find((p) => p.hosts.some((x) => h === x || bare === x));
  if (provider) return provider.resolve(url, ctx);
  if (ctx.allowHosts?.some((x) => h === x.toLowerCase()))
    return spec("generic", url.toString(), VIDEO, h, "fullscreen");
  return null;
}
