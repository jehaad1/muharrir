import muharrirCss from "virtual:muharrir-css-text";
import "@muharrir/styles/muharrir.css";
import { build, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { createPositionService, Editor, type PositionService } from "@muharrir/react";
import { type CSSProperties, type ReactNode, StrictMode, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

/**
 * Hosts an app may put the editor in (`?host=`): a scaled or zoomed box, a scroller, a modal dialog, a page with a sticky
 * header, a shadow tree… The geometry tests measure the same overlays in each. `?locale=ar`, `?theme=dark`, `?two` (a second editor).
 */
declare global {
  interface Window {
    __position?: PositionService;
  }
}
const params = new URLSearchParams(location.search);
const host = params.get("host") ?? "plain";
const ar = params.get("locale") === "ar";
const theme = params.get("theme") === "dark" ? "dark" : "light";
const lines = Number(params.get("lines") ?? 6);

const words = ar ? "كلمات قليلة تكفي سطرا واحدا" : "alpha beta gamma delta";
const mixed = "one اثنان three أربعة five";
const row = (text: string): JSONObject => build.p(build.text(text));
const island = (text: string): JSONObject =>
  build.node("island", {
    preset: "comment",
    doc: build.doc(...(text ? [row(text)] : [build.p()])),
  });
/** `?islands`: two nested editors between the lines, one with words and one empty. */
const content = params.has("islands")
  ? build.doc(row("before"), island("inside words"), row("between"), island(""), row("after"))
  : build.doc(
      ...(params.has("image")
        ? [
            build.node("image", {
              src: `${location.origin}/gray.svg`,
              alt: "Gray",
              width: 50,
            } as never),
          ]
        : []),
      ...(params.has("mixed")
        ? [row(mixed), build.p(), row(`${words} `.repeat(12)), build.node("divider", {})]
        : []),
      ...Array.from({ length: lines }, () => row(words)),
    );

const STYLES: Readonly<Record<string, CSSProperties>> = {
  scale: { transform: "scale(0.8)", transformOrigin: "0 0" },
  zoom: { zoom: 1.25 },
  scroll: { blockSize: 260, overflow: "auto" },
  snap: { blockSize: 260, overflow: "auto", scrollSnapType: "y proximity", scrollPaddingBlock: 40 },
  clip: { overflow: "clip" },
};

/** A native modal dialog: everything outside it is inert, and it is in the browser's top layer. */
function Dialog({ children, scaled }: { children: ReactNode; scaled: boolean }): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Host dialog"
      style={{ inlineSize: 560, ...(scaled ? { transform: "scale(0.8)" } : {}) }}
    >
      {children}
    </dialog>
  );
}

const register = (name: string) => (editor: MuharrirEditor) => {
  window.__muharrir = { ...window.__muharrir, [name]: editor };
  if (name === "doc")
    window.__position = createPositionService(() => (editor.isMounted ? editor.tiptap.view : null));
};

function Subject({ name }: { name: string }): React.JSX.Element {
  return (
    <div className="pg-doc" data-testid={name}>
      <Editor
        preset="blocks"
        toolbar={false}
        theme={theme}
        locale={ar ? "ar" : "en"}
        content={content}
        onReady={register(name)}
        {...(host === "shadow" ? { shadow: { styles: [muharrirCss] } } : {})}
      />
    </div>
  );
}

function App(): React.JSX.Element {
  const subject = <Subject name="doc" />;
  return (
    <Page title="Geometry" dir={ar ? "rtl" : "ltr"} theme={theme}>
      {host === "header" ? <div className="pg-sticky">Header of the app</div> : null}
      {host === "dialog" || host === "scaled-dialog" ? (
        <Dialog scaled={host === "scaled-dialog"}>{subject}</Dialog>
      ) : (
        <div data-testid="host" style={STYLES[host]}>
          {subject}
        </div>
      )}
      {params.has("two") ? <Subject name="second" /> : null}
    </Page>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
