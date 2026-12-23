// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  type EmbedContext,
  embedFrameSources,
  isPublicFetchUrl,
  type JSONObject,
  type MuharrirEditor,
  resolveEmbed,
} from "../src/index.ts";

const ctx: EmbedContext = { parents: ["app.example.com"] };
const src = (u: string, c: EmbedContext = ctx): string | null => resolveEmbed(u, c)?.src ?? null;

describe("embed providers", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?t=90", "https://www.youtube.com/embed/dQw4w9WgXcQ?start=90"],
    [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s",
      "https://www.youtube.com/embed/dQw4w9WgXcQ?start=90",
    ],
    [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=12",
      "https://www.youtube.com/embed/dQw4w9WgXcQ?start=12",
    ],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    ["https://www.youtube.com/shorts/abcDEF12345", "https://www.youtube.com/embed/abcDEF12345"],
    ["https://www.youtube.com/live/abcDEF12345", "https://www.youtube.com/embed/abcDEF12345"],
    ["https://www.youtube.com/embed/abcDEF12345", "https://www.youtube.com/embed/abcDEF12345"],
    [
      "https://www.youtube.com/playlist?list=PLabc123",
      "https://www.youtube.com/embed/videoseries?list=PLabc123",
    ],
    [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc123",
      "https://www.youtube.com/embed/dQw4w9WgXcQ?list=PLabc123",
    ],
    [
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    ["https://vimeo.com/123456789", "https://player.vimeo.com/video/123456789"],
    [
      "https://vimeo.com/123456789/abcdef1234",
      "https://player.vimeo.com/video/123456789?h=abcdef1234",
    ],
    ["https://vimeo.com/channels/staffpicks/123456789", "https://player.vimeo.com/video/123456789"],
    [
      "https://player.vimeo.com/video/123456789?h=abcdef1234",
      "https://player.vimeo.com/video/123456789?h=abcdef1234",
    ],
    ["https://www.loom.com/share/abc123def456", "https://www.loom.com/embed/abc123def456"],
    ["https://www.loom.com/embed/abc123def456", "https://www.loom.com/embed/abc123def456"],
    [
      "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC",
      "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC",
    ],
    [
      "https://open.spotify.com/intl-ar/album/1DFixLWuPkv3KT3TnV35m3",
      "https://open.spotify.com/embed/album/1DFixLWuPkv3KT3TnV35m3",
    ],
    [
      "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
      "https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M",
    ],
    ["https://open.spotify.com/episode/abc123", "https://open.spotify.com/embed/episode/abc123"],
    ["https://open.spotify.com/show/abc123", "https://open.spotify.com/embed/show/abc123"],
    ["https://open.spotify.com/artist/abc123", "https://open.spotify.com/embed/artist/abc123"],
    [
      "https://soundcloud.com/artist/track-name",
      "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack-name",
    ],
    [
      "https://codepen.io/user/pen/AbCdEf",
      "https://codepen.io/user/embed/AbCdEf?default-tab=result",
    ],
    [
      "https://codepen.io/user/full/AbCdEf",
      "https://codepen.io/user/embed/AbCdEf?default-tab=result",
    ],
    [
      "https://docs.google.com/document/d/1AbC_dEf-123/edit",
      "https://docs.google.com/document/d/1AbC_dEf-123/preview",
    ],
    [
      "https://docs.google.com/spreadsheets/d/1AbC_dEf-123/edit#gid=0",
      "https://docs.google.com/spreadsheets/d/1AbC_dEf-123/preview",
    ],
    [
      "https://docs.google.com/presentation/d/1AbC_dEf-123/edit",
      "https://docs.google.com/presentation/d/1AbC_dEf-123/embed",
    ],
    [
      "https://docs.google.com/forms/d/e/1FAIpQLSabc/viewform",
      "https://docs.google.com/forms/d/1FAIpQLSabc/preview",
    ],
    ["https://www.google.com/maps?q=Dubai", "https://www.google.com/maps?q=Dubai&output=embed"],
    [
      "https://www.google.com/maps/place/Eiffel+Tower/@48.85,2.29,17z",
      "https://www.google.com/maps?q=Eiffel%20Tower&output=embed",
    ],
    [
      "https://maps.google.com/maps?q=%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6",
      "https://www.google.com/maps?q=%D8%A7%D9%84%D8%B1%D9%8A%D8%A7%D8%B6&output=embed",
    ],
    ["https://miro.com/app/board/uXjVabc123=/", "https://miro.com/app/live-embed/uXjVabc123=/"],
    [
      "https://www.figma.com/file/abc123/Name?node-id=1%3A2",
      "https://www.figma.com/embed?embed_host=muharrir&url=https%3A%2F%2Fwww.figma.com%2Ffile%2Fabc123%2FName%3Fnode-id%3D1%253A2",
    ],
    [
      "https://www.twitch.tv/somechannel",
      "https://player.twitch.tv/?channel=somechannel&parent=app.example.com",
    ],
    [
      "https://www.twitch.tv/videos/123456",
      "https://player.twitch.tv/?video=123456&parent=app.example.com",
    ],
    [
      "https://clips.twitch.tv/AwesomeClipName",
      "https://clips.twitch.tv/embed?clip=AwesomeClipName&parent=app.example.com",
    ],
  ];
  for (const [input, expected] of cases)
    it(`EC-EMB-01 ${input} → canonical embed URL`, () => expect(src(input)).toBe(expected));

  it("EC-EMB-15 every resolved frame loads from a source embedFrameSources names, and the list has nothing else", () => {
    // CSP source matching as a browser does it for these lists: same origin, and the source's path (if any) a prefix.
    const allowed = (url: string, sources: readonly string[]): boolean => {
      const u = new URL(url);
      return sources.some((s) => {
        const p = new URL(s);
        return (
          p.origin === u.origin && u.pathname.startsWith(p.pathname === "/" ? "/" : p.pathname)
        );
      });
    };
    const all = embedFrameSources();
    const used = new Set<string>();
    for (const [, expected] of cases) {
      expect(allowed(expected, all), expected).toBe(true);
      for (const s of all) if (allowed(expected, [s])) used.add(s);
    }
    const nc = src("https://www.youtube.com/watch?v=dQw4w9WgXcQ", { ...ctx, noCookie: true });
    expect(nc).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    used.add("https://www.youtube-nocookie.com");
    // Loom, Spotify, SoundCloud and CodePen are covered by their own cases below the table.
    for (const u of [
      "https://www.loom.com/share/abc123",
      "https://open.spotify.com/track/abc123",
      "https://soundcloud.com/artist/track",
      "https://codepen.io/someone/pen/abc123",
    ]) {
      const s = src(u);
      expect(s, u).not.toBeNull();
      expect(allowed(s as string, all), u).toBe(true); // as-ok: checked just above
      for (const x of all) if (allowed(s as string, [x])) used.add(x); // as-ok: checked above
    }
    expect([...used].sort()).toEqual([...all].sort());
    expect(embedFrameSources({ noCookie: true })).not.toContain("https://www.youtube.com");
    expect(embedFrameSources({ allowHosts: ["Media.Example"] })).toContain("https://media.example");
  });

  it("EC-EMB-02 Twitch needs a parent: none ⇒ not framed; several parents are all passed", () => {
    expect(src("https://www.twitch.tv/somechannel", {})).toBeNull();
    expect(src("https://www.twitch.tv/somechannel", { parents: ["a.example", "b.example"] })).toBe(
      "https://player.twitch.tv/?channel=somechannel&parent=a.example&parent=b.example",
    );
    expect(src("https://www.twitch.tv/somechannel", { parents: ["bad host!"] })).toBeNull();
  });

  it("EC-EMB-03 not allow-listed, http:, javascript:, credentials and malformed ids are never framed", () => {
    for (const u of [
      "https://evil.example/embed",
      "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "javascript:alert(1)",
      "https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=a b",
      `https://www.youtube.com/watch?v=${"x".repeat(200)}`,
      "https://www.youtube.com/",
      "https://vimeo.com/about",
      "https://open.spotify.com/track/..%2F..",
      "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
      "not a url",
      "",
    ])
      expect(src(u), u).toBeNull();
  });

  it("generic frames only for explicitly allowed hosts", () => {
    expect(src("https://widgets.example/x", { allowHosts: ["widgets.example"] })).toBe(
      "https://widgets.example/x",
    );
    expect(src("https://widgets.example/x", {})).toBeNull();
  });

  it("EC-EMB-13 the Spotify theme follows the page theme; EC-EMB-12 provider aspect ratios are returned", () => {
    expect(src("https://open.spotify.com/track/abc123", { theme: "dark" })).toContain("theme=0");
    expect(resolveEmbed("https://www.youtube.com/shorts/abcDEF12345")?.aspectRatio).toBeLessThan(1);
    expect(resolveEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.aspectRatio).toBeCloseTo(
      16 / 9,
    );
  });
});

describe("SSRF guard for server-side bookmark resolvers", () => {
  it("EC-EMB-10 accepts public https/http hosts", () => {
    for (const u of [
      "https://example.com/a",
      "http://news.example.org/x?y=1",
      "https://93.184.216.34/",
      "https://[2606:4700:4700::1111]/",
    ])
      expect(isPublicFetchUrl(u), u).toBe(true);
  });
  it("EC-EMB-10 refuses private, loopback, link-local, metadata, obfuscated and non-http targets", () => {
    for (const u of [
      "http://localhost/",
      "http://127.0.0.1/",
      "http://0.0.0.0/",
      "http://10.1.2.3/",
      "http://172.16.0.1/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "http://[fe80::1]/",
      "http://[fd00::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:7f00:1]/",
      "http://2130706433/",
      "http://0x7f.1/",
      "http://017700000001/",
      "http://100.64.0.1/",
      "http://metadata.google.internal/",
      "http://printer.local/",
      "http://intranet/",
      "ftp://example.com/",
      "file:///etc/passwd",
      "https://user:pw@example.com/",
      "gopher://example.com",
      "not a url",
    ])
      expect(isPublicFetchUrl(u), u).toBe(false);
  });
});

const open: MuharrirEditor[] = [];
const mk = (blocks: JSONObject[], features: Record<string, unknown> = {}): MuharrirEditor => {
  const el = document.createElement("div");
  document.body.append(el);
  const e = createEditor({
    preset: "blocks",
    content: build.doc(...blocks),
    features: features as never,
  });
  e.mount(el);
  open.push(e);
  return e;
};
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});
interface TNode {
  readonly type: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly content?: readonly TNode[];
}
const first = (e: MuharrirEditor, t: string): TNode | undefined =>
  ((e.getJSON({ compact: false }) as unknown as TNode).content ?? []).find((n) => n.type === t); // as-ok: our schema

describe("embed + bookmark blocks", () => {
  it("EC-EMB-03 an embed renders a sandboxed lazy iframe with a title and minimal permissions", () => {
    const e = mk(
      [{ type: "embed", attrs: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } }],
      { embed: { parents: ["x.example"] } },
    );
    const html = e.getHTML();
    expect(html).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ"');
    expect(html).toContain(
      'sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"',
    );
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('title="YouTube video"');
    expect(html).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(html).not.toMatch(/allow="[^"]*(camera|microphone|geolocation)/);
  });

  it("EC-EMB-03 an unframeable URL falls back to a link card, never an arbitrary iframe", () => {
    const e = mk([{ type: "embed", attrs: { url: "https://evil.example/page" } }]);
    expect(e.getHTML()).not.toContain("<iframe");
    expect(e.getHTML()).toContain("muharrir-embed__fallback");
    expect(e.getHTML()).toContain('href="https://evil.example/page"');
  });

  it("EC-EMB-06 clickToLoad renders a card, nothing third-party loads", () => {
    const e = mk([{ type: "embed", attrs: { url: "https://vimeo.com/123456789" } }], {
      embed: { clickToLoad: true },
    });
    expect(e.getHTML()).not.toContain("<iframe");
  });

  it("embed URLs are https only; junk attributes are dropped", () => {
    const e = mk([
      { type: "embed", attrs: { url: "javascript:alert(1)", provider: "<x>", width: 900 } },
    ]);
    expect(first(e, "embed")?.attrs).toMatchObject({ url: null, provider: null, width: 100 });
  });

  it("EC-EMB-09 hostile bookmark metadata: text stays text, images validated, relative URLs resolved", () => {
    const e = mk([
      {
        type: "bookmark",
        attrs: {
          url: "https://example.com/post",
          title: `<script>alert(1)</script>${"x".repeat(1000)}`,
          description: "<img src=x onerror=alert(1)>",
          image: "javascript:alert(1)",
          favicon: "/favicon.ico",
          siteName: "Ex",
        },
      },
    ]);
    const a = first(e, "bookmark")?.attrs ?? {};
    expect(String(a["title"]).length).toBeLessThanOrEqual(300);
    expect(a["image"]).toBeNull();
    expect(a["favicon"]).toBe("https://example.com/favicon.ico");
    const html = e.getHTML();
    // Hostile text may appear inside a quoted data-* attribute (inert) but never as live markup.
    const probe = new DOMParser().parseFromString(html, "text/html");
    expect(probe.querySelector("script, img[onerror], img[src='x']")).toBeNull();
    expect(probe.querySelector(".muharrir-bookmark__title")?.textContent).toContain("<script>");
  });

  it("bookmark and embed export to Markdown as an autolink and report the loss; HTML round-trips", () => {
    const e = mk([
      { type: "bookmark", attrs: { url: "https://example.com/a", title: "A", description: "D" } },
      { type: "embed", attrs: { url: "https://vimeo.com/123456789", align: "center" } },
    ]);
    const md = e.getMarkdown();
    expect(md.output).toContain("<https://example.com/a>");
    expect(md.output).toContain("<https://vimeo.com/123456789>");
    const b = mk([]);
    b.setContent(e.getHTML(), { contentType: "html" });
    expect(first(b, "bookmark")?.attrs).toMatchObject({
      url: "https://example.com/a",
      title: "A",
      description: "D",
    });
    expect(first(b, "embed")?.attrs).toMatchObject({
      url: "https://vimeo.com/123456789",
      align: "center",
    });
  });
});
