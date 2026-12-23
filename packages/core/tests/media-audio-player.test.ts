// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { audioPlayer, enhanceAudio, formatTime } from "../src/features/media/audio-player.ts";

const LABELS = { play: "Play", pause: "Pause", seek: "Playback position" };

/** jsdom has no playback: an <audio> whose paused/duration/currentTime the test drives. */
const fakeAudio = (): {
  audio: HTMLAudioElement;
  set: (k: "paused" | "duration", v: unknown) => void;
} => {
  const audio = document.createElement("audio");
  audio.setAttribute("controls", "");
  const state: Record<string, unknown> = { paused: true, duration: Number.NaN, ended: false };
  let now = 0;
  Object.defineProperty(audio, "paused", { get: () => state["paused"] });
  Object.defineProperty(audio, "ended", { get: () => state["ended"] });
  Object.defineProperty(audio, "duration", { get: () => state["duration"] });
  Object.defineProperty(audio, "currentTime", {
    get: () => now,
    set: (v: number) => {
      now = v;
      audio.dispatchEvent(new Event("timeupdate"));
    },
  });
  audio.play = vi.fn(() => {
    state["paused"] = false;
    audio.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  audio.pause = vi.fn(() => {
    state["paused"] = true;
    audio.dispatchEvent(new Event("pause"));
  });
  return { audio, set: (k, v) => (state[k] = v) };
};

afterEach(() => document.body.replaceChildren());

describe("EC-MED-31 the audio block plays through the editor's own player", () => {
  it("replaces the browser's controls with one button, a scrubber and the time", () => {
    const { audio } = fakeAudio();
    const p = audioPlayer(document, audio, LABELS);
    document.body.append(audio, p.dom);
    expect(audio.hasAttribute("controls")).toBe(false);
    expect(p.dom.getAttribute("contenteditable")).toBe("false");
    const toggle = p.dom.querySelector("button");
    expect(toggle?.getAttribute("aria-label")).toBe("Play");
    expect(p.dom.querySelector("input[type=range]")?.getAttribute("aria-label")).toBe(
      "Playback position",
    );
    expect(p.dom.querySelector(".muharrir-player__time")?.textContent).toBe("0:00");
  });

  it("the button plays and pauses, and says what it will do next", () => {
    const { audio } = fakeAudio();
    const p = audioPlayer(document, audio, LABELS);
    const toggle = p.dom.querySelector("button");
    toggle?.click();
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(p.dom.hasAttribute("data-playing")).toBe(true);
    expect(toggle?.getAttribute("aria-label")).toBe("Pause");
    toggle?.click();
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(p.dom.hasAttribute("data-playing")).toBe(false);
    expect(toggle?.getAttribute("aria-label")).toBe("Play");
  });

  it("follows the clip's time and moves it when the scrubber moves", () => {
    const { audio, set } = fakeAudio();
    const p = audioPlayer(document, audio, LABELS);
    set("duration", 192);
    audio.dispatchEvent(new Event("loadedmetadata"));
    audio.currentTime = 48;
    const seek = p.dom.querySelector<HTMLInputElement>("input[type=range]");
    expect(seek?.max).toBe("192");
    expect(p.dom.querySelector(".muharrir-player__time")?.textContent).toBe("0:48 / 3:12");
    expect(p.dom.style.getPropertyValue("--muharrir-player-progress")).toBe("25%");
    if (!seek) throw new Error("no scrubber");
    seek.value = "96";
    seek.dispatchEvent(new Event("input"));
    expect(audio.currentTime).toBe(96);
    expect(seek.getAttribute("aria-valuetext")).toBe("1:36 / 3:12");
  });

  it("a block that goes away stops its sound", () => {
    const { audio } = fakeAudio();
    const p = audioPlayer(document, audio, LABELS);
    p.dom.querySelector("button")?.click();
    p.dispose();
    expect(audio.pause).toHaveBeenCalled();
  });

  it("formats times as m:ss or h:mm:ss, unknown as --:--", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(75.9)).toBe("1:15");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(formatTime(Number.NaN)).toBe("--:--");
  });
});

describe("EC-MED-33 a static rendering's audio gets the editor's player", () => {
  const page = (): {
    root: HTMLElement;
    audio: HTMLAudioElement;
    set: (k: "paused" | "duration", v: unknown) => void;
  } => {
    const { audio, set } = fakeAudio();
    const root = document.createElement("article");
    const figure = document.createElement("figure");
    figure.className = "muharrir-figure muharrir-audio";
    const frame = document.createElement("div");
    frame.className = "muharrir-media__frame";
    frame.append(audio);
    figure.append(frame);
    root.append(figure);
    document.body.append(root);
    return { root, audio, set };
  };

  it("replaces the browser's controls with a labeled player that plays", () => {
    const { root, audio } = page();
    enhanceAudio(root, LABELS);
    expect(audio.hasAttribute("controls")).toBe(false);
    const toggle = root.querySelector<HTMLButtonElement>(".muharrir-player__toggle");
    expect(toggle?.getAttribute("aria-label")).toBe("Play");
    expect(root.querySelector(".muharrir-player__seek")?.getAttribute("aria-label")).toBe(
      "Playback position",
    );
    toggle?.click();
    expect(audio.play).toHaveBeenCalled();
    expect(toggle?.getAttribute("aria-label")).toBe("Pause");
  });

  it("is safe to call twice and gives the controls back on teardown", () => {
    const { root, audio } = page();
    const undo = enhanceAudio(root, LABELS);
    enhanceAudio(root, LABELS);
    expect(root.querySelectorAll(".muharrir-player")).toHaveLength(1);
    undo();
    expect(root.querySelector(".muharrir-player")).toBeNull();
    expect(audio.hasAttribute("controls")).toBe(true);
  });

  it("leaves a block without a source alone", () => {
    const root = document.createElement("article");
    const figure = document.createElement("figure");
    figure.className = "muharrir-figure muharrir-audio";
    const frame = document.createElement("div");
    frame.className = "muharrir-media__frame";
    figure.append(frame);
    root.append(figure);
    enhanceAudio(root, LABELS);
    expect(root.querySelector(".muharrir-player")).toBeNull();
  });
});
