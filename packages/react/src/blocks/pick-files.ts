/** `accept` attribute per media kind. */
// module-state-ok: immutable lookup
export const ACCEPT: Readonly<Record<"image" | "video" | "audio" | "file", string>> = {
  image: "image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml,image/heic",
  video: "video/mp4,video/webm,video/quicktime",
  audio: "audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/flac",
  file: "",
};

/**
 * Open the native file picker. Must run synchronously inside the user's gesture (a click or key press), so the
 * slash/menu handlers call it before anything asynchronous. The input is detached afterward.
 */
export function pickFiles(
  accept: string,
  multiple: boolean,
  onPicked: (files: readonly File[]) => void,
): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = multiple;
  if (accept) input.accept = accept;
  input.style.display = "none";
  input.addEventListener(
    "change",
    () => {
      const files = Array.from(input.files ?? []);
      input.remove();
      if (files.length > 0) onPicked(files);
    },
    { once: true },
  );
  // Canceling fires no event in every browser: the element simply stays unattached and is garbage collected.
  document.body.append(input);
  input.click();
}
