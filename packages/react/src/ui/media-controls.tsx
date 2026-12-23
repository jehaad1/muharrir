import type { MediaContext, MuharrirEditor } from "@muharrir/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorContext } from "../context/editor-context.tsx";
import { attachMediaKeys, beginMediaResize } from "../geometry/media-resize.ts";
import { useAnchored } from "../geometry/use-anchored.ts";
import { useCoarsePointer } from "../hooks/use-coarse-pointer.ts";
import { useEditorState } from "../hooks/use-editor-state.ts";
import { Icon } from "./icons.tsx";
import { Menu } from "./menu.tsx";
import { Overlay } from "./overlay.tsx";
import { IconButton, Separator } from "./primitives.tsx";

type Align = "start" | "center" | "end" | "full";

// module-state-ok: immutable lookup
const ALIGNS = [
  { value: "start", icon: "align-start", label: "media.alignStart" },
  { value: "center", icon: "align-center", label: "media.alignCenter" },
  { value: "end", icon: "align-end", label: "media.alignEnd" },
  { value: "full", icon: "width-full", label: "media.alignFull" },
] as const;

/**
 * Alignment as one button that opens the choices: on a phone the whole bar has to fit 320 px of window with 44 px
 * targets. The menu takes the focus, so the bar is told to stay meanwhile (`onOpen`).
 */
function AlignMenu({
  editor,
  value,
  full,
  onOpen,
  onSelect,
}: {
  readonly editor: MuharrirEditor;
  readonly value: string | null;
  readonly full: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly onSelect: (value: Align) => void;
}): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const show = (el: HTMLElement | null): void => {
    setAnchor(el);
    onOpen(el !== null);
  };
  const choices = ALIGNS.filter((a) => full || a.value !== "full");
  return (
    <>
      <IconButton
        icon={choices.find((a) => a.value === value)?.icon ?? "align-start"}
        label={editor.t.t("media.align")}
        tabIndex={-1}
        aria-haspopup="menu"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => show(e.currentTarget)}
      />
      {anchor ? (
        <Menu
          open
          anchor={anchor}
          label={editor.t.t("media.align")}
          items={choices.map((a) => ({
            id: a.value,
            label: editor.t.t(a.label),
            icon: <Icon name={a.icon} />,
            checked: a.value === value,
          }))}
          onDismiss={() => {
            show(null);
            editor.focus();
          }}
          onSelect={(id) => {
            const choice = choices.find((a) => a.value === id);
            show(null);
            if (choice) onSelect(choice.value);
            editor.focus();
          }}
        />
      ) : null}
    </>
  );
}

const update = (
  editor: MuharrirEditor,
  media: MediaContext,
  attrs: Record<string, unknown>,
): void => {
  const args = { pos: media.pos, attrs };
  if (media.kind === "image") editor.commands.updateImage(args);
  else if (media.kind === "video") editor.commands.updateVideo(args);
  else if (media.kind === "audio") editor.commands.updateAudio(args);
  else editor.commands.updateFile(args);
};

const ACCEPT: Readonly<Record<string, string>> = {
  image: "image/*",
  video: "video/*",
  audio: "audio/*",
};

/** "Choose the file again" for an interrupted upload whose bytes were not kept (EC-STO-12). */
function ChooseFileButton({
  editor,
  uploadId,
  kind,
  onPick,
}: {
  editor: MuharrirEditor;
  uploadId: string;
  kind: string;
  onPick: () => void;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton
        icon="upload"
        label={editor.t.t("upload.chooseFile")}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => input.current?.click()}
      />
      <input
        ref={input}
        type="file"
        hidden
        tabIndex={-1}
        accept={ACCEPT[kind] ?? ""}
        aria-label={editor.t.t("upload.chooseFile")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void editor.uploads.attachFile(uploadId, file).then(onPick);
        }}
      />
    </>
  );
}

/** The drag handle at the inline-end bottom corner of a selected image/video. */
function ResizeHandle({
  editor,
  media,
  figure,
}: {
  editor: MuharrirEditor;
  media: MediaContext;
  figure: HTMLElement;
}): React.JSX.Element | null {
  const ctx = useEditorContext();
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const root = ctx.rootRef.current;
    if (root) setHost(ctx.portalHost(root).element);
  }, [ctx]);
  // On the picture's own corner: the caption under it is not what is being resized.
  const picture = figure.querySelector(".muharrir-media__frame") ?? figure;
  const pos = useAnchored(picture, el, { placement: "bottom-end", offset: -10, padding: 0 });
  if (!host) return null;
  const node = (
    <div
      ref={setEl}
      className="muharrir-media-handle"
      role="slider"
      tabIndex={-1}
      aria-label={editor.t.t("media.resize")}
      aria-valuemin={5}
      aria-valuemax={100}
      aria-valuenow={media.width ?? 100}
      data-ready={pos.ready ? "" : undefined}
      style={{ left: 0, top: 0, transform: `translate(${pos.x}px, ${pos.y}px)` }}
      onPointerDown={(e) => beginMediaResize(editor, media, figure, e.nativeEvent)}
    />
  );
  return createPortal(node, host);
}

/** The element of the block at `pos`, or null (no block, or the editor is not mounted). */
function blockElement(editor: MuharrirEditor, pos: number): HTMLElement | null {
  if (pos < 0 || !editor.isMounted) return null;
  const dom = editor.tiptap.view.nodeDOM(pos);
  return dom instanceof HTMLElement ? dom : null;
}

/**
 * Tools for the selected media block: align, full width, alternative text, download, delete; for an upload
 * placeholder: cancel / retry / remove. Pointer-first (buttons never take focus); `Alt+←/→` resizes from the keyboard.
 */
export function MediaControls(): React.JSX.Element | null {
  const { editor, rootRef } = useEditorContext();
  useEffect(() => attachMediaKeys(editor), [editor]);
  // The words an empty caption shows, in the editor's language (drawn by CSS, never part of the document).
  const caption = editor.t.t("media.caption");
  useEffect(() => {
    rootRef.current?.style.setProperty("--muharrir-caption-label", JSON.stringify(caption));
  }, [rootRef, caption]);
  const media = useEditorState(editor, (e) => e.selection.media());
  const ui = useEditorState(editor, (e) => ({ editable: e.isEditable, focused: e.isFocused }));
  const [altOpen, setAltOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const coarse = useCoarsePointer(typeof window === "undefined" ? null : window);
  const [alt, setAlt] = useState("");
  const pos = media?.pos ?? -1;
  // Attribute changes (an upload finishing, align, width, alternative text) make ProseMirror re-create the node's DOM:
  // re-resolve then.
  const domKey = `${media?.src ?? ""}|${media?.uploadId ?? ""}|${media?.align ?? ""}|${media?.width ?? ""}|${media?.alt ?? ""}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: domKey stands for the attributes that rebuild the DOM
  const kept = useMemo(() => blockElement(editor, pos), [editor, pos, domKey]);
  // Any other rebuild leaves the kept element out of the document: an anchor that is gone keeps the tools hidden (and
  // under the text that follows), so look the block up again.
  const figure = kept?.isConnected ? kept : blockElement(editor, pos);
  // `requireAlt`: selecting an image that has no alternative text (and is not marked decorative) asks for one.
  const needsAlt =
    media?.kind === "image" &&
    media.requireAlt &&
    media.alt === null &&
    media.src !== null &&
    media.nodeSelected;
  const askKey = needsAlt ? `${media?.pos}` : "";
  useEffect(() => {
    setAltOpen(askKey !== "");
    setAlt(media?.alt ?? "");
  }, [media?.alt, askKey]);

  // The alt-text field takes focus from the editor: keep the tools open while it is in use.
  const visible =
    media !== null && ui.editable && (ui.focused || altOpen || menuOpen) && figure !== null;
  const t = (key: Parameters<MuharrirEditor["t"]["t"]>[0]): string => editor.t.t(key);
  const remove = (): void => {
    if (media?.uploadId) editor.uploads.cancel(media.uploadId);
    else if (media) editor.commands.deleteSelection();
    editor.focus();
  };
  const state = media?.uploadId ? editor.uploads.stateOf(media.uploadId) : null;
  const sized = media?.kind === "image" || media?.kind === "video";
  const aligned = sized || media?.kind === "audio";
  const act = (fn: () => void) => ({
    tabIndex: -1,
    onMouseDown: (e: React.MouseEvent): void => e.preventDefault(),
    onClick: fn,
  });
  const setAlign = (value: Align): void => {
    if (media) update(editor, media, { align: media.align === value ? null : value });
  };

  return (
    <>
      <Overlay
        open={visible}
        anchor={figure}
        className="muharrir-bubble muharrir-media-tools"
        role="toolbar"
        label={t("media.align")}
        placement="top"
        offset={8}
      >
        {media && state === "uploading" ? (
          <IconButton icon="x" label={t("upload.cancel")} {...act(remove)} />
        ) : null}
        {media && (state === "failed" || state === "interrupted") ? (
          <>
            {state === "interrupted" && media.uploadId ? (
              <ChooseFileButton
                editor={editor}
                uploadId={media.uploadId}
                kind={media.kind}
                onPick={() => editor.focus()}
              />
            ) : null}
            {state === "failed" && media.uploadId ? (
              <IconButton
                icon="refresh"
                label={t("upload.retry")}
                {...act(() => media.uploadId && editor.uploads.retry(media.uploadId))}
              />
            ) : null}
            <IconButton icon="trash" label={t("upload.remove")} {...act(remove)} />
          </>
        ) : null}
        {media && state === null ? (
          <>
            {aligned ? (
              <>
                {coarse ? (
                  <AlignMenu
                    editor={editor}
                    value={media.align}
                    full={sized}
                    onOpen={setMenuOpen}
                    onSelect={setAlign}
                  />
                ) : (
                  ALIGNS.filter((a) => sized || a.value !== "full").map((a) => (
                    <IconButton
                      key={a.value}
                      icon={a.icon}
                      label={t(a.label)}
                      pressed={media.align === a.value}
                      {...act(() => setAlign(a.value))}
                    />
                  ))
                )}
                <Separator />
              </>
            ) : null}
            {media.kind === "image" ? (
              altOpen ? (
                <input
                  className="muharrir-input muharrir-media-alt"
                  aria-label={t("media.alt")}
                  placeholder={media.requireAlt ? t("media.altPrompt") : undefined}
                  aria-required={media.requireAlt || undefined}
                  value={alt}
                  // biome-ignore lint/a11y/noAutofocus: the user just asked to edit the alternative text
                  autoFocus
                  onChange={(e) => setAlt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      update(editor, media, { alt: alt.trim() === "" ? null : alt });
                      setAltOpen(false);
                      editor.focus();
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      setAltOpen(false);
                      editor.focus();
                    }
                  }}
                />
              ) : (
                <>
                  <IconButton
                    icon="alt"
                    label={t("media.alt")}
                    pressed={media.alt !== null && media.alt !== ""}
                    {...act(() => setAltOpen(true))}
                  />
                  <IconButton
                    icon="eye"
                    label={t("media.decorative")}
                    pressed={media.alt === ""}
                    {...act(() => update(editor, media, { alt: media.alt === "" ? null : "" }))}
                  />
                </>
              )
            ) : null}
            {media.src ? (
              <a
                className="muharrir-btn"
                data-variant="ghost"
                data-icon-only=""
                href={media.src}
                download={media.name ?? ""}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("media.download")}
                title={t("media.download")}
                tabIndex={-1}
              >
                <Icon name="download" />
              </a>
            ) : null}
            <IconButton icon="trash" label={t("upload.remove")} {...act(remove)} />
          </>
        ) : null}
      </Overlay>
      {visible && media?.nodeSelected && sized && state === null && figure ? (
        <ResizeHandle editor={editor} media={media} figure={figure} />
      ) : null}
    </>
  );
}
