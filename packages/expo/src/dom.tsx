import type { ChangeEvent, JSONValue, MuharrirEditor } from "@muharrir/core";
import { Editor, type EditorProps } from "@muharrir/react";
import {
  type CSSProperties,
  type ForwardRefExoticComponent,
  forwardRef,
  type RefAttributes,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createDomHandle } from "./handle.ts";
import { mentionDirectoryFromAction, uploaderFromActions } from "./native-actions.ts";
import type { DomEditorHandle, DomEditorProps, DomEvent, DomSafeArea } from "./props.ts";

/** Props of {@link DomEditor}: the bridge-safe {@link DomEditorProps} plus webview-local extras. */
export interface DomEditorWebProps extends DomEditorProps {
  /**
   * Things that cannot cross the bridge, built inside the `.dom.tsx` file: an AI provider (`openRouter({ endpoint,
   * getAuthToken })`), extra features, custom UI parts. Applied after the bridge props.
   */
  readonly local?: Partial<EditorProps>;
}

const px = (n: number): string => `${Math.max(0, Math.round(n))}px`;

/** CSS custom properties carrying the native safe area into the editor (and its portals). */
export function safeAreaStyle(area: DomSafeArea | undefined): CSSProperties | undefined {
  if (!area) return undefined;
  return {
    "--muharrir-safe-top": px(area.top),
    "--muharrir-safe-right": px(area.right),
    "--muharrir-safe-bottom": px(area.bottom),
    "--muharrir-safe-left": px(area.left),
  } as CSSProperties; // as-ok: custom properties are not in CSSProperties
}

// module-state-ok: immutable empty event payload, never mutated
const EMPTY: Record<string, JSONValue> = {};

/**
 * The editor for an Expo DOM component (`"use dom"`): maps serializable props and native actions onto `<Editor>`.
 * Uploads sign natively and PUT in the webview, mentions search natively, changes are reported through `onChange`,
 * reads are request/response through `onEvent`, and the imperative handle is JSON-in / void-out.
 *
 * @example
 * "use dom";
 * export default function RichEditor(props: DomEditorProps) { return <DomEditor {...props} />; }
 * @since 1.0.0
 */
export const DomEditor: ForwardRefExoticComponent<
  DomEditorWebProps & RefAttributes<DomEditorHandle>
> = forwardRef<DomEditorHandle, DomEditorWebProps>(function DomEditor(props, ref) {
  // Actions change identity every native render; the editor must not be rebuilt for that.
  const latest = useRef(props);
  latest.current = props;
  const editorRef = useRef<MuharrirEditor | null>(null);
  const [ready, setReady] = useState<MuharrirEditor | null>(null);
  // Every native render sends a new copy of the document: only another `documentKey` means another document.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above, a changed copy is not a change
  const content = useMemo(() => props.content, [props.documentKey]);

  const emit = useCallback((event: DomEvent): void => {
    const handler = latest.current.onEvent;
    if (!handler) return;
    // A rejected native action must never surface as an unhandled rejection inside the webview.
    void Promise.resolve()
      .then(() => handler(event))
      .catch(() => undefined);
  }, []);
  useImperativeHandle(ref, () => createDomHandle(() => editorRef.current, emit), [emit]);

  const hasSign = props.signUpload !== undefined;
  const hasUsers = props.searchUsers !== undefined;
  const hasPages = props.searchPages !== undefined;
  const uploader = useMemo(
    () =>
      hasSign
        ? uploaderFromActions((meta) => {
            const sign = latest.current.signUpload;
            if (!sign) return Promise.reject(new Error("signUpload is not available."));
            return sign(meta);
          })
        : undefined,
    [hasSign],
  );
  const mentions = useMemo(() => {
    const users = hasUsers
      ? mentionDirectoryFromAction(async (q) => (await latest.current.searchUsers?.(q)) ?? [])
      : undefined;
    const pages = hasPages
      ? mentionDirectoryFromAction(async (q) => (await latest.current.searchPages?.(q)) ?? [])
      : undefined;
    return users || pages
      ? { ...(users ? { users } : {}), ...(pages ? { pages } : {}) }
      : undefined;
  }, [hasUsers, hasPages]);

  const onChange = useCallback(
    (event: ChangeEvent): void => {
      const handler = latest.current.onChange;
      if (!handler) return;
      void Promise.resolve()
        .then(() =>
          handler(event.getJSON(), {
            version: event.version,
            source: event.source,
            dirty: event.dirty,
          }),
        )
        .catch((error: unknown) =>
          emit({
            name: "error",
            payload: {
              code: "E_IO",
              message: error instanceof Error ? error.message : "onChange failed",
            },
          }),
        );
    },
    [emit],
  );
  const onReady = useCallback(
    (editor: MuharrirEditor): void => {
      editorRef.current = editor;
      setReady(editor);
      emit({ name: "ready", payload: EMPTY });
    },
    [emit],
  );

  // Curated, JSON-only events (focus/blur drive native chrome; upload progress drives native progress UI).
  useEffect(() => {
    if (!ready) return;
    const offs = [
      ready.on("focus", () => emit({ name: "focus", payload: EMPTY })),
      ready.on("blur", () => emit({ name: "blur", payload: EMPTY })),
      ready.on("notice", (n) => emit({ name: "notice", payload: { ...n } })),
      ready.on("upload", (u) =>
        emit({ name: "upload", payload: JSON.parse(JSON.stringify(u)) as JSONValue }),
      ), // as-ok: UploadEvent is plain data; the round trip strips anything that is not JSON
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [ready, emit]);

  // A native switch between reading and writing. Only a change of the prop counts: the editor may have locked itself
  // (the server refused its changes), and a mere re-render must not open it again.
  const mode = props.mode ?? "edit";
  const applied = useRef(mode);
  useEffect(() => {
    if (!ready || applied.current === mode) return;
    applied.current = mode;
    ready.setMode(mode);
  }, [ready, mode]);

  const style = safeAreaStyle(props.safeArea);
  return (
    <Editor
      preset={props.preset ?? "blocks"}
      {...(props.features ? { features: props.features } : {})}
      {...(props.locale ? { locale: props.locale } : {})}
      {...(props.dir ? { dir: props.dir } : {})}
      {...(props.mode ? { mode: props.mode } : {})}
      {...(content ? { content } : {})}
      {...(props.documentKey !== undefined ? { documentKey: props.documentKey } : {})}
      {...(props.placeholder ? { placeholder: props.placeholder } : {})}
      theme={props.theme ?? "system"}
      toolbar={props.toolbar ?? false}
      mobileToolbar={props.mobileToolbar ?? true}
      motion={props.reducedMotion ? "reduce" : "auto"}
      frame="none"
      width="full"
      {...(style ? { style } : {})}
      {...(uploader ? { uploader } : {})}
      {...(mentions ? { mentions } : {})}
      onChange={onChange}
      onReady={onReady}
      {...props.local}
    />
  );
});
