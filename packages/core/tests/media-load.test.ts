// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isNetworkUrl } from "../src/features/media/loader.ts";
import { build, createEditor, type MuharrirEditor, type Uploader } from "../src/index.ts";

const open: MuharrirEditor[] = [];
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const image = (src: string) => build.node("image", { src, alt: "a" });
function mk(src: string, uploader?: Partial<Uploader>) {
  const el = document.createElement("div");
  document.body.append(el);
  const notices: { code: string; message: string }[] = [];
  const e = createEditor({
    preset: "blocks",
    content: build.doc(image(src), build.p()),
    ...(uploader
      ? { uploader: { sign: async () => ({ url: "x", publicUrl: "x" }), ...uploader } as Uploader }
      : {}),
  });
  e.on("notice", (n) => notices.push(n));
  e.mount(el);
  open.push(e);
  const figure = (): HTMLElement =>
    el.querySelector<HTMLElement>("figure.muharrir-image") as HTMLElement;
  const img = (): HTMLImageElement => figure().querySelector("img") as HTMLImageElement;
  return { e, el, figure, img, notices };
}
const fire = (el: Element, type: "error" | "load"): void => {
  el.dispatchEvent(new Event(type));
};

describe("EC-MED-18 · a 404 right after upload (CDN not consistent yet) is retried with backoff", () => {
  it("retries up to ~8 s, then shows the broken state with a Retry button and a notice", async () => {
    const { figure, img, notices } = mk("https://cdn.test/new.png");
    expect(figure().dataset["loadState"]).toBe("loading");
    expect(img().getAttribute("src")).toBe("https://cdn.test/new.png");
    const seen: string[] = [];
    for (const delay of [250, 500, 1000, 2000, 4000]) {
      fire(img(), "error");
      expect(figure().dataset["loadState"]).toBe("retrying");
      await vi.advanceTimersByTimeAsync(delay);
      seen.push(img().getAttribute("src") ?? "");
    }
    expect(seen).toEqual([
      "https://cdn.test/new.png?muharrir-retry=1",
      "https://cdn.test/new.png?muharrir-retry=2",
      "https://cdn.test/new.png?muharrir-retry=3",
      "https://cdn.test/new.png?muharrir-retry=4",
      "https://cdn.test/new.png?muharrir-retry=5",
    ]);
    expect(figure().querySelector(".muharrir-media__error")).toBeNull(); // no error box while it is merely retrying
    fire(img(), "error"); // the sixth failure is final
    expect(figure().dataset["loadState"]).toBe("error");
    expect(figure().querySelector(".muharrir-media__error")).not.toBeNull();
    expect(notices.map((n) => n.code)).toContain("media.load-failed");
    // The notice is read by people (hosts show it as a toast): never the address, which may carry a signature.
    for (const n of notices) expect(n.message).not.toContain("cdn.test");
  });

  it("a successful load stops the retries and resets the budget; the document `src` is never changed", async () => {
    const { e, figure, img } = mk("https://cdn.test/a.png?w=10");
    fire(img(), "error");
    await vi.advanceTimersByTimeAsync(250);
    expect(img().getAttribute("src")).toBe("https://cdn.test/a.png?w=10&muharrir-retry=1");
    fire(img(), "load");
    expect(figure().dataset["loadState"]).toBe("ready");
    expect(figure().dataset["loadAttempt"]).toBeUndefined();
    expect(JSON.stringify(e.getJSON())).toContain('"src":"https://cdn.test/a.png?w=10"');
    expect(JSON.stringify(e.getJSON())).not.toContain("muharrir-retry");
  });

  it("the Retry button starts over; `loadRetryDelays` configures the schedule; data: URLs are never retried", async () => {
    const { figure, img } = mk("https://cdn.test/b.png", { loadRetryDelays: [10] });
    fire(img(), "error");
    await vi.advanceTimersByTimeAsync(10);
    fire(img(), "error");
    expect(figure().dataset["loadState"]).toBe("error");
    figure().querySelector<HTMLButtonElement>(".muharrir-media__retry")?.click();
    expect(figure().dataset["loadState"]).toBe("loading");
    expect(figure().querySelector(".muharrir-media__error")).toBeNull(); // gone again while it retries
    expect(img().getAttribute("src")).toMatch(/muharrir-retry=/);
    expect(isNetworkUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(false);
    expect(isNetworkUrl("blob:https://x.test/1")).toBe(false);
    expect(isNetworkUrl("/uploads/a.png")).toBe(true);
  });

  it("signed URLs are retried by signing again, not by adding a query parameter", async () => {
    const resolveUrl = vi.fn(
      async (src: string) => `${src}?X-Amz-Signature=${resolveUrl.mock.calls.length}`,
    );
    const { img } = mk("https://bucket.test/a.png", { resolveUrl, loadRetryDelays: [10, 10] });
    await vi.advanceTimersByTimeAsync(0);
    expect(img().getAttribute("src")).toBe("https://bucket.test/a.png?X-Amz-Signature=1");
    fire(img(), "error"); // expired: re-sign once, immediately
    await vi.advanceTimersByTimeAsync(0);
    expect(img().getAttribute("src")).toBe("https://bucket.test/a.png?X-Amz-Signature=2");
    fire(img(), "error"); // still failing: backoff, then sign again
    await vi.advanceTimersByTimeAsync(10);
    expect(resolveUrl).toHaveBeenCalledTimes(3);
    expect(img().getAttribute("src")).not.toContain("muharrir-retry");
  });
});

describe("EC-MED-19 · private buckets: signed GET URLs, refreshed before they expire", () => {
  it("the element shows the resolved URL (no request for the bare `src`); the document keeps the stable `src`", async () => {
    const resolveUrl = vi.fn(async () => ({
      url: "https://s3.test/a.png?sig=1",
      expiresAt: 10_000_000,
    }));
    const { e, img } = mk("https://bucket.test/a.png", { resolveUrl });
    expect(img().hasAttribute("src")).toBe(false); // nothing is requested before signing
    await vi.advanceTimersByTimeAsync(0);
    expect(img().getAttribute("src")).toBe("https://s3.test/a.png?sig=1");
    expect(resolveUrl).toHaveBeenCalledWith("https://bucket.test/a.png", { kind: "image" });
    expect(e.getHTML()).toContain("https://bucket.test/a.png");
    expect(e.getHTML()).not.toContain("sig=1");
  });

  it("a view that is rebuilt (resize, undo) reuses the cached URL instead of signing again", async () => {
    const resolveUrl = vi.fn(async () => ({
      url: "https://s3.test/a.png?sig=1",
      expiresAt: Date.now() + 3_600_000,
    }));
    const { e, el } = mk("https://bucket.test/a.png", { resolveUrl });
    await vi.advanceTimersByTimeAsync(0);
    const block = e.blocks.list()[0];
    e.blocks.update(block?.id as never, { attrs: { width: 50 } } as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(resolveUrl).toHaveBeenCalledTimes(1);
    expect(el.querySelector("img")?.getAttribute("src")).toBe("https://s3.test/a.png?sig=1");
  });

  it("refreshes the URL shortly before `expiresAt`, swapping once the new image has loaded (no flash)", async () => {
    let n = 0;
    const resolveUrl = vi.fn(async () => ({
      url: `https://s3.test/a.png?sig=${++n}`,
      expiresAt: Date.now() + 60_000,
    }));
    class FakeImage {
      onload: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const { el } = mk("https://bucket.test/a.png", { resolveUrl });
    const win = el.ownerDocument.defaultView as unknown as { Image: unknown };
    win.Image = FakeImage;
    await vi.advanceTimersByTimeAsync(0);
    expect(el.querySelector("img")?.getAttribute("src")).toContain("sig=1");
    await vi.advanceTimersByTimeAsync(31_000); // 60 s TTL − 30 s skew
    expect(resolveUrl).toHaveBeenCalledTimes(2);
    expect(el.querySelector("img")?.getAttribute("src")).toContain("sig=2");
  });

  it("a resolver that fails is retried like any failed load, then reported", async () => {
    const resolveUrl = vi.fn(async () => {
      throw new Error("403");
    });
    const { figure, notices } = mk("https://bucket.test/a.png", {
      resolveUrl,
      loadRetryDelays: [5, 5],
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(resolveUrl).toHaveBeenCalledTimes(3);
    expect(figure().dataset["loadState"]).toBe("error");
    expect(notices.map((n) => n.code)).toContain("media.load-failed");
  });
});

describe("EC-MED-18 · a picture that never loads keeps a calm, named state and is never removed", () => {
  it("shows a drawn mark, the alternative text, one line and Try again; the node stays in the document", async () => {
    const { e, figure, img } = mk("https://cdn.test/tide.webp", { loadRetryDelays: [10] });
    fire(img(), "error");
    await vi.advanceTimersByTimeAsync(10);
    fire(img(), "error");
    const box = figure().querySelector(".muharrir-media__error");
    expect(box?.querySelector("svg.muharrir-media__error-mark")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(box?.querySelector(".muharrir-media__error-name")?.textContent).toBe("a");
    expect(box?.querySelector(".muharrir-media__error-message")?.textContent).toBe(
      "This picture didn’t load",
    );
    expect(box?.querySelector(".muharrir-media__retry")?.textContent).toBe("Try again");
    expect(box?.getAttribute("aria-label")).toBe("This picture didn’t load: a");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(JSON.stringify(e.getJSON())).toContain('"src":"https://cdn.test/tide.webp"');
  });

  it("names it by its file when there is no alternative text, never by an opaque address", async () => {
    const { failureName } = await import("../src/features/media/failure.ts");
    expect(failureName({ alt: "" }, "https://x.test/pics/Low%20tide.webp?w=960")).toBe(
      "Low tide.webp",
    );
    expect(failureName({ title: " Moon " }, "https://x.test/a.png")).toBe("Moon");
    expect(failureName({}, "/f/k17abc9")).toBeNull();
    expect(failureName({}, "https://x.test/")).toBeNull();
    expect(failureName({}, "https://x.test/%E0%A4%A.png")).toBe("%E0%A4%A.png");
  });
});
