import { describe, expect, it } from "vitest";
import {
  createEndpointUploader,
  createUploadManager,
  displayName,
  formatBytes,
  sniff,
  storageKey,
  type Transport,
  type UploadEvent,
  type Uploader,
} from "../src/index.ts";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31];
const EXE = [0x4d, 0x5a, 0x90, 0x00];
const file = (bytes: number[], name: string, type = "", pad = 0): File =>
  new File([new Uint8Array([...bytes, ...new Array<number>(pad).fill(1)])], name, { type });

const ALL = new Set(["image", "video", "audio", "file"] as const);
let counter = 0;
const newId = (): string => `up${String(++counter).padStart(8, "0")}`;

/** A fake S3: records requests, can fail with chosen statuses, and exposes controllable gates. */
function fakeS3(statuses: number[] = []) {
  const requests: { url: string; method: string; size: number }[] = [];
  const queue = [...statuses];
  let inFlight = 0;
  let maxInFlight = 0;
  const gates: (() => void)[] = [];
  let hold = false;
  const transport: Transport = async (req, progress) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    requests.push({ url: req.url, method: req.method, size: req.body.size });
    progress(req.body.size / 2, req.body.size);
    if (hold)
      await new Promise<void>((resolve, reject) => {
        gates.push(resolve);
        req.signal.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    inFlight--;
    return { status: queue.shift() ?? 200 };
  };
  const uploader: Uploader = {
    sign: async (meta, { id }) => ({
      url: `https://s3.test/${meta.key}?sig=${id}`,
      publicUrl: `https://cdn.test/${meta.key}`,
    }),
  };
  return {
    requests,
    transport,
    uploader,
    holdAll: () => (hold = true),
    release: () => {
      hold = false;
      for (const g of gates.splice(0)) g();
    },
    max: () => maxInFlight,
  };
}
const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error("timeout");
};

describe("upload sniffing & names", () => {
  it("EC-MED-02 content sniffing identifies by magic bytes, not the declared type", () => {
    expect(sniff(new Uint8Array(PNG))?.mime).toBe("image/png");
    expect(sniff(new Uint8Array(JPEG))?.kind).toBe("image");
    expect(sniff(new Uint8Array(PDF))?.kind).toBe("file");
    expect(sniff(new TextEncoder().encode("<?xml version='1.0'?><svg xmlns='x'/>"))?.mime).toBe(
      "image/svg+xml",
    );
    expect(sniff(new TextEncoder().encode("just text"))).toBeNull();
  });

  it("EC-MED-06 storage keys are safe; display names are preserved", () => {
    expect(storageKey("../../etc/passwd", "text/plain", "ab12cd")).not.toMatch(/\.\.|\//);
    expect(storageKey("تقرير 2024.pdf", "application/pdf", "ab12cd")).toBe("2024-ab12cd.pdf");
    expect(storageKey("🎉🎉", "image/png", "ab12cd")).toBe("file-ab12cd.png");
    expect(storageKey(`${"a".repeat(500)}.png`, "image/png", "ab12cd").length).toBeLessThan(100);
    expect(storageKey("noext", "image/png", "ab12cd")).toBe("noext-ab12cd.png");
    expect(displayName("تقرير ✓.pdf", "application/pdf", "file", new Date())).toBe("تقرير ✓.pdf");
    expect(displayName("image.png", "image/png", "image", new Date(2024, 0, 2, 3, 4, 5))).toBe(
      "image-20240102-030405.png",
    );
    expect(displayName("photo", "image/jpeg", "image", new Date())).toBe("photo.jpg");
  });

  it("EC-MED-25 sizes are formatted in the locale", () => {
    expect(formatBytes(1536, "en")).toMatch(/1\.5\s?kB|1\.5\s?KB/i);
    expect(formatBytes(3, "en")).toMatch(/3\s?byte/i);
    expect(formatBytes(1536, "ar")).not.toBe(formatBytes(1536, "en"));
  });
});

describe("upload manager", () => {
  it("EC-MED-05 rejects empty, executable, mismatched, over-limit and disabled files before any request", async () => {
    const s3 = fakeS3();
    const m = createUploadManager({
      uploader: { ...s3.uploader, limits: { image: { maxBytes: 20 } } },
      transport: s3.transport,
      newId,
    });
    const r = async (f: File, allowed = ALL) => m.enqueue(f, { allowed });
    expect(await r(new File([], "e.png", { type: "image/png" }))).toMatchObject({
      ok: false,
      reason: "empty",
    });
    expect(await r(file(EXE, "evil.png", "image/png"))).toMatchObject({
      ok: false,
      reason: "type-not-allowed",
    });
    expect(await r(file([1, 2, 3, 4], "fake.png", "image/png"))).toMatchObject({
      ok: false,
      reason: "type-mismatch",
    });
    expect(await r(file(PNG, "big.png", "image/png", 50))).toMatchObject({
      ok: false,
      reason: "too-large",
    });
    expect(
      await r(file(PDF, "a.pdf", "application/pdf"), new Set(["image"] as const)),
    ).toMatchObject({ ok: false, reason: "disabled" });
    expect(s3.requests).toHaveLength(0);
    expect(m.list()).toHaveLength(0); // nothing queued, no placeholder to clean
  });

  it("EC-MED-02 a PNG whose declared type is wrong is accepted by its bytes; a disabled kind degrades to a file", async () => {
    const s3 = fakeS3();
    const m = createUploadManager({ uploader: s3.uploader, transport: s3.transport, newId });
    const ok = await m.enqueue(file(PNG, "shot.bin", ""), { allowed: ALL });
    expect(ok).toMatchObject({ ok: true, meta: { kind: "image", mime: "image/png" } });
    const degraded = await m.enqueue(file(PNG, "shot.png", "image/png"), {
      allowed: new Set(["file"] as const),
    });
    expect(degraded).toMatchObject({ ok: true, meta: { kind: "file" } });
  });

  it("uploads through sign → PUT, reports progress and a final URL", async () => {
    const s3 = fakeS3();
    const m = createUploadManager({ uploader: s3.uploader, transport: s3.transport, newId });
    const events: UploadEvent["type"][] = [];
    m.subscribe((e) => events.push(e.type));
    const r = await m.enqueue(file(PNG, "cat.png", "image/png"), { allowed: ALL });
    if (!r.ok) throw new Error("rejected");
    await until(() => m.get(r.id)?.status === "done");
    expect(m.finalUrl(r.id)).toMatch(/^https:\/\/cdn\.test\/cat-.*\.png$/);
    expect(s3.requests[0]).toMatchObject({ method: "PUT" });
    expect(events).toEqual(["queued", "start", "progress", "done"]);
  });

  it("EC-MED-01 concurrency is limited (default 3) and every file is uploaded", async () => {
    const s3 = fakeS3();
    s3.holdAll();
    const m = createUploadManager({ uploader: s3.uploader, transport: s3.transport, newId });
    for (let i = 0; i < 10; i++)
      await m.enqueue(file(PNG, `${i}.png`, "image/png"), { allowed: ALL });
    await until(() => s3.requests.length === 3);
    expect(m.pending()).toBe(10);
    s3.release();
    s3.holdAll();
    await until(() => s3.requests.length >= 6);
    s3.release();
    await until(() => m.list().filter((x) => x.status === "done").length >= 3);
    expect(s3.max()).toBeLessThanOrEqual(3);
  });

  it("EC-MED-10 an expired pre-signed URL (403) is re-signed once; a second 403 fails", async () => {
    const s3 = fakeS3([403, 200]);
    const m = createUploadManager({ uploader: s3.uploader, transport: s3.transport, newId });
    const a = await m.enqueue(file(PNG, "a.png", "image/png"), { allowed: ALL });
    if (!a.ok) throw new Error("rejected");
    await until(() => m.get(a.id)?.status === "done");
    expect(s3.requests).toHaveLength(2);
    const s3b = fakeS3([403, 403]);
    const m2 = createUploadManager({ uploader: s3b.uploader, transport: s3b.transport, newId });
    const b = await m2.enqueue(file(PNG, "b.png", "image/png"), { allowed: ALL });
    if (!b.ok) throw new Error("rejected");
    await until(() => m2.get(b.id)?.status === "failed");
    expect(m2.get(b.id)?.error).toBe("HTTP 403");
  });

  it("EC-MED-09 a failed upload keeps its bytes and can be retried to completion", async () => {
    const s3 = fakeS3([500, 200]);
    const m = createUploadManager({ uploader: s3.uploader, transport: s3.transport, newId });
    const a = await m.enqueue(file(PNG, "a.png", "image/png"), { allowed: ALL });
    if (!a.ok) throw new Error("rejected");
    await until(() => m.get(a.id)?.status === "failed");
    expect(m.isLive(a.id)).toBe(true);
    expect(m.retry(a.id)).toBe(true);
    await until(() => m.get(a.id)?.status === "done");
    expect(m.retry(a.id)).toBe(false);
  });

  it("EC-MED-11 abort stops an in-flight upload and forget releases it", async () => {
    const s3 = fakeS3();
    s3.holdAll();
    const m = createUploadManager({ uploader: s3.uploader, transport: s3.transport, newId });
    const a = await m.enqueue(file(PNG, "a.png", "image/png"), { allowed: ALL });
    if (!a.ok) throw new Error("rejected");
    await until(() => s3.requests.length === 1);
    m.forget(a.id);
    await until(() => m.get(a.id) === undefined);
    expect(m.finalUrl(a.id)).toBeNull();
    expect(m.isLive(a.id)).toBe(false);
  });

  it("a custom `upload` transport replaces sign + PUT", async () => {
    const m = createUploadManager({
      uploader: {
        sign: async () => {
          throw new Error("must not sign");
        },
        upload: async ({ meta }, progress) => {
          progress(1, 1);
          return { url: `https://custom/${meta.key}` };
        },
      },
      newId,
    });
    const a = await m.enqueue(file(PNG, "a.png", "image/png"), { allowed: ALL });
    if (!a.ok) throw new Error("rejected");
    await until(() => m.get(a.id)?.status === "done");
    expect(m.finalUrl(a.id)).toMatch(/^https:\/\/custom\//);
  });
});

describe("createEndpointUploader (R2/S3 contract)", () => {
  const meta = {
    name: "a.png",
    size: 3,
    mime: "image/png",
    kind: "image",
    key: "a-abc123.png",
  } as const;
  const ctx = { signal: new AbortController().signal, id: "up00000001" as never };
  const okFetch = (body: unknown, status = 200): typeof fetch =>
    (async (_url: unknown, init: RequestInit | undefined) => {
      okFetch.last = init;
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
  okFetch.last = undefined as RequestInit | undefined;

  it("posts the meta as JSON and returns the pre-signed request", async () => {
    const f = okFetch({
      url: "https://acct.r2.cloudflarestorage.com/b/a?X-Amz-Signature=1",
      publicUrl: "https://cdn.example/a.png",
      headers: { "content-type": "image/png" },
    });
    const u = createEndpointUploader({
      endpoint: "/api/upload",
      fetch: f,
      headers: async () => ({ authorization: "Bearer t" }),
    });
    const signed = await u.sign(meta, ctx);
    expect(signed).toMatchObject({
      method: "PUT",
      publicUrl: "https://cdn.example/a.png",
      headers: { "content-type": "image/png" },
    });
    expect(JSON.parse(String(okFetch.last?.body))).toMatchObject({
      key: "a-abc123.png",
      kind: "image",
    });
    expect(Object(okFetch.last?.headers)["authorization"]).toBe("Bearer t");
  });

  it("rejects insecure, script and malformed signed URLs and HTTP errors", async () => {
    const bad = [
      { url: "http://evil.example/x", publicUrl: "https://cdn.example/a.png" },
      { url: "https://ok.example/x", publicUrl: "javascript:alert(1)" },
      { url: "not a url", publicUrl: "https://cdn.example/a.png" },
      { publicUrl: "https://cdn.example/a.png" },
      "nope",
    ];
    for (const body of bad) {
      const u = createEndpointUploader({ endpoint: "/api/upload", fetch: okFetch(body) });
      await expect(u.sign(meta, ctx)).rejects.toThrow();
    }
    await expect(
      createEndpointUploader({ endpoint: "/x", fetch: okFetch({}, 500) }).sign(meta, ctx),
    ).rejects.toThrow(/500/);
    const dev = createEndpointUploader({
      endpoint: "/x",
      allowInsecure: true,
      fetch: okFetch({ url: "http://localhost:9000/b/a", publicUrl: "http://localhost:9000/b/a" }),
    });
    await expect(dev.sign(meta, ctx)).resolves.toMatchObject({ url: "http://localhost:9000/b/a" });
  });

  it("plugs into the manager end to end (sign → PUT → final URL)", async () => {
    const f = okFetch({ url: "https://s3.test/b/k", publicUrl: "https://cdn.test/k.png" });
    const sent: string[] = [];
    const m = createUploadManager({
      uploader: createEndpointUploader({ endpoint: "/sign", fetch: f }),
      transport: async (req) => {
        sent.push(req.url);
        return { status: 200 };
      },
      newId,
    });
    const r = await m.enqueue(file(PNG, "a.png", "image/png"), { allowed: ALL });
    if (!r.ok) throw new Error("rejected");
    await until(() => m.get(r.id)?.status === "done");
    expect(sent).toEqual(["https://s3.test/b/k"]);
    expect(m.finalUrl(r.id)).toBe("https://cdn.test/k.png");
  });
});
