import type { ChatLimits } from "@muharrir/core";
import { type ChangeEvent, type CSSProperties, useEffect, useRef } from "react";
import { EditorContent } from "../components/editor-content.tsx";
import { type ThemeName, useEditorContext } from "../context/editor-context.tsx";
import { EditorProvider } from "../context/editor-provider.tsx";
import { useCoarsePointer } from "../hooks/use-coarse-pointer.ts";
import type { MentionDirectories } from "../inline/inline-menu.tsx";
import { InlineMenuGate as InlineMenu } from "../lazy/gates.tsx";
import { Icon } from "../ui/icons.tsx";
import { Button, IconButton } from "../ui/primitives.tsx";
import { type UseChatComposerOptions, useChatComposer } from "./use-chat-composer.ts";

/** Props of {@link ChatComposer}. */
export interface ChatComposerProps extends Omit<UseChatComposerOptions, "submitOn"> {
  /** Default: Enter sends on a precise pointer, ⌘/Ctrl+Enter on touch (Enter is then a newline). */
  readonly submitOn?: "enter" | "mod-enter" | "auto";
  /** Auto-grow: the surface is `min` rows tall and scrolls inside after `max`. */
  readonly rows?: { readonly min: number; readonly max: number };
  readonly mentions?: MentionDirectories;
  readonly limits?: ChatLimits;
  readonly className?: string;
  readonly theme?: ThemeName;
  readonly autoFocus?: boolean;
  /** Label of the send button (default: the localized "Send"; edit mode: "Save"). */
  readonly sendLabel?: string;
}

/**
 * A rich message composer (`docs/internals/profiles.md §3`): auto-growing editor, attachments tray, counters, draft restore, send
 * button, announcements. Enter sends (never during IME composition), ⇧↵ is a newline; the composer clears only after
 * `onSubmit` resolves, a failure keeps everything and offers a retry with the same idempotency key.
 */
export function ChatComposer({
  submitOn = "auto",
  rows = { min: 1, max: 8 },
  mentions,
  className,
  theme,
  autoFocus,
  sendLabel,
  ...options
}: ChatComposerProps): React.JSX.Element {
  const coarse = useCoarsePointer(typeof window === "undefined" ? null : window);
  const effective = submitOn === "auto" ? (coarse ? "mod-enter" : "enter") : submitOn;
  const { editor, composer, state } = useChatComposer({
    ...options,
    submitOn: effective,
    editor: {
      ...(options.editor ?? {}),
      // The on-screen keyboard shows a Send key only when plain Enter sends.
      attributes: { enterkeyhint: effective === "enter" ? "send" : "enter" },
    },
  });
  const t = editor.t;
  const edit = options.mode === "edit";
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) editor.focus("end");
  }, [editor, autoFocus]);
  const style = {
    "--muharrir-chat-rows-min": rows.min,
    "--muharrir-chat-rows-max": rows.max,
  } as CSSProperties; // as-ok: custom properties
  const send = sendLabel ?? t.t(edit ? "chat.save" : "chat.send");
  const sending = state.status === "sending";
  const limit = options.limits?.characters;
  const pick = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (files.length > 0) void composer.addFiles(files);
  };
  return (
    <EditorProvider
      editor={editor}
      {...(theme ? { theme } : {})}
      {...(className ? { className } : {})}
      onKeyDownCapture={(e) => {
        const ne = e.nativeEvent;
        const handled = composer.handleKeyDown({
          key: e.key,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          isComposing: ne.isComposing,
          keyCode: e.keyCode,
        });
        if (handled) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onPaste={(e) => {
        // Files go to the tray, not into the text (the editor's own paste pipeline only sees text/HTML).
        const files = [...e.clipboardData.files];
        if (files.length > 0 && options.uploader) {
          e.preventDefault();
          void composer.addFiles(files);
        }
      }}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files];
        if (files.length > 0 && options.uploader) {
          e.preventDefault();
          void composer.addFiles(files);
        }
      }}
    >
      <div className="muharrir-chat" style={style} {...(sending ? { "data-busy": "" } : {})}>
        {state.attachments.length > 0 ? (
          <ul className="muharrir-chat__tray" aria-label={t.t("chat.attachments")}>
            {state.attachments.map((a) => (
              <li key={a.id} className="muharrir-chat__file" data-status={a.status}>
                <Icon name={a.kind === "image" ? "image" : "file"} />
                <span className="muharrir-chat__file-name">{a.name}</span>
                {a.status === "uploading" ? (
                  <progress
                    max={1}
                    value={a.progress}
                    aria-label={t.t("chat.uploading", { name: a.name })}
                  />
                ) : null}
                {a.status === "failed" ? (
                  <IconButton
                    icon="refresh"
                    label={t.t("chat.retryAttachment", { name: a.name })}
                    onClick={() => composer.retryAttachment(a.id)}
                  />
                ) : null}
                <IconButton
                  icon="x"
                  label={t.t("chat.removeAttachment", { name: a.name })}
                  onClick={() => composer.removeAttachment(a.id)}
                />
              </li>
            ))}
          </ul>
        ) : null}
        <EditorContent
          editor={editor}
          className="muharrir-chat__input"
          aria-label={t.t("chat.label")}
        />
        {editor.features.has("mention") || editor.features.has("emoji") ? (
          <InlineMenu {...(mentions ? { directories: mentions } : {})} />
        ) : null}
        {state.status === "error" && state.error ? (
          <p className="muharrir-chat__error" role="alert">
            {t.t("chat.sendFailed", { error: state.error })}
          </p>
        ) : null}
        {state.draftError ? <p className="muharrir-chat__error">{t.t("chat.draftError")}</p> : null}
        <div className="muharrir-chat__bar">
          {options.uploader ? (
            <>
              <input
                ref={file}
                type="file"
                multiple
                hidden
                tabIndex={-1}
                aria-hidden="true"
                onChange={pick}
              />
              <IconButton
                icon="plus"
                label={t.t("chat.attach")}
                onClick={() => file.current?.click()}
              />
            </>
          ) : null}
          <span className="muharrir-chat__spacer" />
          {limit !== undefined && state.nearLimit ? (
            <span
              className="muharrir-chat__counter"
              {...(state.over.characters ? { "data-over": "" } : {})}
              aria-live="polite"
            >
              {t.t("chat.counter", { used: state.characters, max: limit })}
            </span>
          ) : null}
          <Button
            variant="primary"
            className="muharrir-chat__send"
            aria-disabled={!state.canSend}
            onClick={() => {
              if (state.canSend) void composer.submit();
              else if (state.status === "error") void composer.submit();
            }}
          >
            {sending ? t.t("chat.sending") : state.status === "error" ? t.t("chat.retry") : send}
          </Button>
        </div>
      </div>
      <Announcements status={state.status} />
    </EditorProvider>
  );
}

/** Polite announcement after a successful send (failures are `role=alert` in the markup). */
function Announcements({ status }: { readonly status: "idle" | "sending" | "error" }): null {
  const { announce, editor } = useEditorContext();
  const previous = useRef(status);
  useEffect(() => {
    if (previous.current === "sending" && status === "idle") announce(editor.t.t("chat.sent"));
    previous.current = status;
  }, [status, announce, editor]);
  return null;
}
