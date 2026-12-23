/** Texts of the audio player (`media.play`, `media.pause`, `media.seek`). */
export interface AudioPlayerLabels {
  readonly play: string;
  readonly pause: string;
  readonly seek: string;
}

/** The player's DOM and its teardown. */
export interface AudioPlayer {
  readonly dom: HTMLElement;
  readonly dispose: () => void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Play: a soft triangle; pause: two bars (24-unit box, drawn with `currentColor`). */
const PLAY_PATH =
  "M8 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z";
const PAUSE_PATH = "M7 5h3v14H7zM14 5h3v14h-3z";

/**
 * `m:ss` (or `h:mm:ss`) for a time in seconds; an unknown time is `--:--`.
 *
 * @example
 * formatTime(75) // "1:15"
 * @since 1.0.0
 */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * A quiet player for an audio block in place of the browser's own controls (which differ per browser and ignore the
 * editor's theme): one round play button, a scrubber that fills with the accent, and the time. The `<audio>` element
 * stays the source of truth; the player only mirrors its events. Static renderings (`<Content>`, exports) keep the
 * native controls until {@link enhanceAudio} gives them the same player.
 *
 * @example
 * const player = audioPlayer(document, audioEl, { play: "Play", pause: "Pause", seek: "Position" });
 * frame.append(player.dom);
 * @since 1.0.0
 */
export function audioPlayer(
  doc: Document,
  audio: HTMLAudioElement,
  labels: AudioPlayerLabels,
): AudioPlayer {
  audio.removeAttribute("controls");
  const dom = doc.createElement("div");
  dom.className = "muharrir-player";
  dom.setAttribute("contenteditable", "false");

  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "muharrir-player__toggle";
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  toggle.append(svg);

  const seek = doc.createElement("input");
  seek.type = "range";
  seek.className = "muharrir-player__seek";
  seek.min = "0";
  seek.max = "0";
  seek.step = "any";
  seek.value = "0";
  seek.setAttribute("aria-label", labels.seek);

  const time = doc.createElement("span");
  time.className = "muharrir-player__time";
  time.setAttribute("aria-hidden", "true");

  dom.append(toggle, seek, time);

  const paint = (): void => {
    const playing = !audio.paused && !audio.ended;
    dom.toggleAttribute("data-playing", playing);
    path.setAttribute("d", playing ? PAUSE_PATH : PLAY_PATH);
    toggle.setAttribute("aria-label", playing ? labels.pause : labels.play);
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const at = Math.min(audio.currentTime, duration || audio.currentTime);
    seek.max = String(duration);
    seek.value = String(at);
    seek.setAttribute(
      "aria-valuetext",
      `${formatTime(at)} / ${formatTime(duration || Number.NaN)}`,
    );
    dom.style.setProperty(
      "--muharrir-player-progress",
      `${duration > 0 ? (at / duration) * 100 : 0}%`,
    );
    time.textContent =
      duration > 0 ? `${formatTime(at)} / ${formatTime(duration)}` : formatTime(at);
  };

  // While it plays, the thumb, the fill and the time are painted every frame from the one source, `currentTime`
  // (`timeupdate` alone fires about four times a second, so the label and the thumb would drift apart between events).
  const win = doc.defaultView;
  let frame = 0;
  const tick = (): void => {
    paint();
    frame = !audio.paused && !audio.ended && win ? win.requestAnimationFrame(tick) : 0;
  };
  const onPlaying = (): void => {
    if (frame === 0 && win) frame = win.requestAnimationFrame(tick);
  };
  const stopTicking = (): void => {
    if (frame !== 0) win?.cancelAnimationFrame(frame);
    frame = 0;
  };

  const onToggle = (): void => {
    if (audio.paused || audio.ended) void audio.play().catch(() => paint());
    else audio.pause();
  };
  const onSeek = (): void => {
    const to = Number(seek.value);
    if (Number.isFinite(to)) audio.currentTime = to;
    paint();
  };
  // Forward is toward the end of the line. Safari moves the thumb of a right-to-left bar the other way, and how far a
  // press goes differs per browser: here it is 5 s, or a tenth of a short clip.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const rtl = win?.getComputedStyle(seek).direction === "rtl";
    const by = Math.min(5, Number(seek.max) / 10) * ((e.key === "ArrowLeft") === rtl ? 1 : -1);
    seek.value = String(Number(seek.value) + by); // the bar keeps it between its ends
    onSeek();
  };
  // The button never takes the editor's selection or focus away on a pointer press.
  const keep = (e: Event): void => e.preventDefault();
  const events = [
    "play",
    "pause",
    "ended",
    "timeupdate",
    "loadedmetadata",
    "durationchange",
    "emptied",
  ] as const;
  for (const name of events) audio.addEventListener(name, paint);
  audio.addEventListener("play", onPlaying);
  audio.addEventListener("playing", onPlaying);
  toggle.addEventListener("mousedown", keep);
  toggle.addEventListener("click", onToggle);
  seek.addEventListener("input", onSeek);
  seek.addEventListener("keydown", onKey);
  paint();

  return {
    dom,
    dispose: () => {
      for (const name of events) audio.removeEventListener(name, paint);
      audio.removeEventListener("play", onPlaying);
      audio.removeEventListener("playing", onPlaying);
      stopTicking();
      toggle.removeEventListener("mousedown", keep);
      toggle.removeEventListener("click", onToggle);
      seek.removeEventListener("input", onSeek);
      seek.removeEventListener("keydown", onKey);
      // A detached <audio> keeps playing: a rebuilt or deleted block must fall silent.
      try {
        audio.pause();
      } catch {
        // Environments without media playback (jsdom) have nothing to stop.
      }
    },
  };
}

/**
 * Gives every audio block of a static rendering (`<Content>`, a published page) the editor's own player in place of the
 * browser's controls, so a reader sees what the writer saw. The server-rendered `<audio controls>` stays the fallback
 * for a page without script. Blocks that already have a player are left alone, so calling it twice is safe. The returned
 * teardown removes the players and gives the controls back.
 *
 * @example
 * const labels = { play: t("media.play"), pause: t("media.pause"), seek: t("media.seek") };
 * const undo = enhanceAudio(articleElement, labels);
 * @since 1.0.0
 */
export function enhanceAudio(root: Element, labels: AudioPlayerLabels): () => void {
  const added: AudioPlayer[] = [];
  const restore: HTMLAudioElement[] = [];
  for (const audio of root.querySelectorAll<HTMLAudioElement>(".muharrir-media__frame > audio")) {
    const frame = audio.parentElement;
    if (!frame || frame.querySelector(":scope > .muharrir-player")) continue;
    const player = audioPlayer(root.ownerDocument, audio, labels);
    frame.append(player.dom);
    added.push(player);
    restore.push(audio);
  }
  return () => {
    for (const player of added) {
      player.dispose();
      player.dom.remove();
    }
    for (const audio of restore) audio.setAttribute("controls", "");
  };
}
