import { expect, type Page, test } from "@playwright/test";
import { docSurface } from "./helpers.ts";

/** Three seconds of silence: enough to seek in and to play. */
const WAV = (() => {
  const rate = 8000;
  const n = rate * 3;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
})();

/** Serve the clip with byte ranges, so the browser can seek in it. */
async function serveClip(page: Page): Promise<void> {
  await page.route("https://cdn.test/clip.wav*", (route) => {
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers()["range"] ?? "");
    const headers = { "accept-ranges": "bytes" };
    if (!m) return route.fulfill({ status: 200, contentType: "audio/wav", headers, body: WAV });
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : WAV.length - 1;
    return route.fulfill({
      status: 206,
      contentType: "audio/wav",
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${WAV.length}` },
      body: WAV.subarray(start, end + 1),
    });
  });
}

async function openClip(page: Page, dir: "ltr" | "rtl"): Promise<void> {
  await serveClip(page);
  await page.goto("/?media");
  await expect(docSurface(page)).toBeVisible();
  await page.evaluate((d) => {
    window.__muharrir?.["doc"]?.setContent({
      type: "doc",
      attrs: { dir: d },
      content: [{ type: "audio", attrs: { src: "https://cdn.test/clip.wav" } }],
    });
  }, dir);
  await expect(page.locator(".pg-doc .muharrir-player")).toBeVisible();
  await page.evaluate(async () => {
    const audio = document.querySelector<HTMLAudioElement>(
      ".pg-doc .muharrir-media__frame > audio",
    );
    if (!audio) throw new Error("no audio");
    audio.preload = "auto";
    audio.load();
    await new Promise((r) => audio.addEventListener("loadedmetadata", r, { once: true }));
  });
}

const seekTo = (page: Page, seconds: number) =>
  page.evaluate(async (t) => {
    const audio = document.querySelector<HTMLAudioElement>(
      ".pg-doc .muharrir-media__frame > audio",
    );
    if (!audio) throw new Error("no audio");
    audio.currentTime = t;
    await new Promise((r) => audio.addEventListener("seeked", r, { once: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, seconds);

/**
 * Where the scrubber is drawn, read from its pixels: the accent-colored columns on the track's middle row (the fill)
 * and on a row above the track that only the round thumb reaches.
 */
async function scrubber(page: Page): Promise<{
  left: number;
  right: number;
  thumb: number;
  fillFrom: number;
  fillTo: number;
  label: string;
}> {
  const seek = page.locator(".pg-doc .muharrir-player__seek");
  const shot = (
    await seek.screenshot({ animations: "disabled", caret: "hide", scale: "css" })
  ).toString("base64");
  return page.evaluate(async (png) => {
    const seekEl = document.querySelector<HTMLInputElement>(".pg-doc .muharrir-player__seek");
    const toggle = document.querySelector<HTMLElement>(".pg-doc .muharrir-player__toggle");
    if (!seekEl || !toggle) throw new Error("no player");
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(img, 0, 0);
    const accent = getComputedStyle(toggle).backgroundColor.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
    const isAccent = (x: number, y: number): boolean => {
      const [r = 0, g = 0, b = 0] = ctx.getImageData(x, y, 1, 1).data;
      return (
        Math.abs(r - (accent[0] ?? 0)) < 40 &&
        Math.abs(g - (accent[1] ?? 0)) < 40 &&
        Math.abs(b - (accent[2] ?? 0)) < 40
      );
    };
    const mid = Math.floor(img.height / 2);
    const above = mid - 4; // the track is 4px tall; the thumb is 12px
    const cols = (y: number): number[] => {
      const out: number[] = [];
      for (let x = 0; x < img.width; x++) if (isAccent(x, y)) out.push(x);
      return out;
    };
    const thumbCols = cols(above);
    const fillCols = cols(mid);
    const r = seekEl.getBoundingClientRect();
    return {
      left: 0,
      right: r.width,
      thumb: thumbCols.length ? (Math.min(...thumbCols) + Math.max(...thumbCols)) / 2 : Number.NaN,
      fillFrom: fillCols.length ? Math.min(...fillCols) : Number.NaN,
      fillTo: fillCols.length ? Math.max(...fillCols) : Number.NaN,
      label:
        document.querySelector<HTMLElement>(".pg-doc .muharrir-player__time")?.textContent ?? "",
    };
  }, shot);
}

for (const dir of ["ltr", "rtl"] as const) {
  test(`EC-MED-31 the scrubber moves with the reading direction: thumb, fill and time agree (${dir})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await openClip(page, dir);
    const THUMB = 12;
    for (const at of [1, 2]) {
      await seekTo(page, at);
      const s = await scrubber(page);
      const p = at / 3;
      // A native range keeps the thumb inside the track: its center travels over width - thumb.
      const travel = s.right - THUMB;
      const expected = dir === "rtl" ? s.right - THUMB / 2 - p * travel : THUMB / 2 + p * travel;
      expect(Math.abs(s.thumb - expected)).toBeLessThan(3);
      // The fill runs from the start edge (the right in RTL) to the thumb.
      if (dir === "rtl") {
        expect(s.fillTo).toBeGreaterThan(s.right - 3);
        expect(Math.abs(s.fillFrom - s.thumb)).toBeLessThan(THUMB);
      } else {
        expect(s.fillFrom).toBeLessThan(3);
        expect(Math.abs(s.fillTo - s.thumb)).toBeLessThan(THUMB);
      }
      expect(s.label).toBe(`0:0${at} / 0:03`);
    }
  });

  test(`EC-MED-31 the arrow keys follow the direction on screen (${dir})`, async ({ page }) => {
    await openClip(page, dir);
    await seekTo(page, 1);
    const seek = page.locator(".pg-doc .muharrir-player__seek");
    await seek.focus();
    const value = () => seek.evaluate((el: HTMLInputElement) => Number(el.value));
    const before = await value();
    // Forward is toward the end of the line: left in RTL, right in LTR.
    await page.keyboard.press(dir === "rtl" ? "ArrowLeft" : "ArrowRight");
    await expect.poll(value).toBeGreaterThan(before);
    const after = await value();
    await page.keyboard.press(dir === "rtl" ? "ArrowRight" : "ArrowLeft");
    await expect.poll(value).toBeLessThan(after);
  });
}

test("EC-MED-31 while it plays, the time and the thumb are painted from one source every frame", async ({
  page,
}) => {
  await openClip(page, "rtl");
  await page.locator(".pg-doc .muharrir-player__toggle").click();
  const frames = await page.evaluate(async () => {
    const audio = document.querySelector<HTMLAudioElement>(
      ".pg-doc .muharrir-media__frame > audio",
    );
    const seek = document.querySelector<HTMLInputElement>(".pg-doc .muharrir-player__seek");
    const time = document.querySelector<HTMLElement>(".pg-doc .muharrir-player__time");
    if (!audio || !seek || !time) throw new Error("no player");
    const out: { value: number; ct: number; label: string }[] = [];
    await new Promise<void>((done) => {
      const read = () => {
        // Read after this frame's paint work: the next frame's callbacks run after the player's.
        out.push({
          value: Number(seek.value),
          ct: audio.currentTime,
          label: time.textContent ?? "",
        });
        if (out.length < 60 && !audio.paused) requestAnimationFrame(read);
        else done();
      };
      requestAnimationFrame(read);
    });
    audio.pause();
    return out;
  });
  expect(frames.length).toBeGreaterThan(30);
  const fmt = (s: number) => `0:${String(Math.floor(s)).padStart(2, "0")} / 0:03`;
  let changes = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (!f) continue;
    // The label always says what the thumb shows.
    expect(f.label).toBe(fmt(f.value));
    // The thumb is never more than a frame behind the sound.
    expect(Math.abs(f.ct - f.value)).toBeLessThan(0.1);
    if (i > 0 && f.value !== frames[i - 1]?.value) changes++;
  }
  // It moves on most frames, not four times a second.
  expect(changes).toBeGreaterThan(frames.length / 2);
});
