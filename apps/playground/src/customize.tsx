import "@muharrir/styles/muharrir.css";
import {
  build,
  defineNestedEditorBlock,
  type JSONObject,
  LOCALES,
  type LocaleDefinition,
} from "@muharrir/core";
import {
  Button,
  Editor,
  type EditorComponents,
  type EditorProps,
  type EditorUI,
  useCounts,
  useEditorContext,
} from "@muharrir/react";
import { type CSSProperties, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";
import "./customize.css";

/** One small editor per way to make Muharrir yours (`?locale=ar`, `?theme=dark`): `docs/recipes/customize.md`. */
const params = new URLSearchParams(location.search);
const ar = params.get("locale") === "ar";
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.lang = ar ? "ar" : "en";
document.documentElement.dir = ar ? "rtl" : "ltr";
const say = (en: string, arabic: string): string => (ar ? arabic : en);
const text = (value: string): JSONObject => build.doc(build.p(build.text(value)));

// 1. Tokens: any `--muharrir-*` variable, set on the root (or in your own CSS).
const BRAND = {
  "--muharrir-accent": theme === "dark" ? "#7ad1b4" : "#0b6e55",
  "--muharrir-accent-hover": theme === "dark" ? "#97dfc7" : "#095844",
  "--muharrir-accent-subtle": theme === "dark" ? "#12342a" : "#e6f4ef",
  "--muharrir-accent-fg": theme === "dark" ? "#0a1f18" : "#ffffff",
  "--muharrir-font-sans": "Georgia, 'Noto Naskh Arabic', serif",
} as CSSProperties; // as-ok: React types know no custom properties

// 2. Items: rows of your own in the menus, a button of your own in the toolbar, and rows taken away.
const signature = say("Signature", "التوقيع");
const sign = (e: Parameters<NonNullable<EditorProps["onReady"]>>[0]): boolean =>
  e.commands.insertText(say("Ada Lovelace", "آدا لوفلايس"));
const ITEMS: EditorUI = {
  slash: {
    add: [{ id: "signature", title: signature, icon: "sparkles", group: "text", run: sign }],
    remove: ["toc", "pageBreak"],
    order: ["lists", "text"],
  },
  blockMenu: {
    add: [
      {
        id: "important",
        label: say("Mark as important", "ميّزه كمهم"),
        icon: "star",
        run: (id, e) => void e.blocks.update(id, { attrs: { backgroundColor: "yellow-bg" } }),
      },
    ],
    remove: ["m-lang", "m-dir"],
  },
  bubble: { items: ["bold", "italic", "link"] },
};

// 4. Components: your own part where the built-in one would stand.
function Counts(): React.JSX.Element {
  const { editor } = useEditorContext();
  const { words } = useCounts(editor);
  return (
    <p className="cz-counts" role="status" dir="ltr">
      {editor.t.number(words)} / {editor.t.number(100)}
    </p>
  );
}
const COMPONENTS: EditorComponents = { StatusBar: Counts };

// 6. Words: a locale is data, so a few messages can be yours.
const base = LOCALES[ar ? "ar" : "en"] as LocaleDefinition; // as-ok: both are built in
const WORDS: LocaleDefinition = {
  ...base,
  messages: { ...base.messages, "editor.placeholder": say("Dear diary…", "مذكرتي العزيزة…") },
};

// 7. A block of your own, with an editor inside it.
const recipeCard = defineNestedEditorBlock({
  id: "recipeCard",
  storage: { kind: "attr" },
  editor: { preset: "comment" },
  label: say("Recipe", "وصفة"),
});

function Example({ title, ...props }: EditorProps & { readonly title: string }): React.JSX.Element {
  return (
    <section className="pg-section" aria-label={title}>
      <h2>{title}</h2>
      <Editor preset="blocks" theme={theme} locale={ar ? "ar" : "en"} toolbar={false} {...props} />
    </section>
  );
}

function App(): React.JSX.Element {
  return (
    <Page title={say("Make it yours", "خصّص المحرر")} dir={ar ? "rtl" : "ltr"} theme={theme}>
      <Example
        title={say("Tokens", "المتغيرات")}
        toolbar={["bold", "italic", "|", "bulletList", "taskList"]}
        style={BRAND}
        content={build.doc(
          build.p(
            build.text(say("Your colors and your type, ", "ألوانك وخطك، ")),
            build.text(
              say("links too.", "والروابط أيضا."),
              build.marks.link("https://example.com"),
            ),
          ),
        )}
      />
      <Example
        title={say("Items", "العناصر")}
        ui={ITEMS}
        toolbar={["bold", "|", { id: "signature", label: signature, icon: "sparkles", run: sign }]}
        content={text(say("Signed by ", "بتوقيع "))}
      />
      <Example
        title={say("Slots", "المواضع")}
        content={text(
          say(
            "The line above and the buttons below are the page's own.",
            "السطر أعلاه والأزرار أدناه من الصفحة نفسها.",
          ),
        )}
        slots={{
          header: <p className="cz-title">{say("Weekly notes", "ملاحظات الأسبوع")}</p>,
          footer: (editor) => (
            <div className="cz-foot">
              <Button onClick={() => editor.commands.undo()}>{say("Discard", "تجاهل")}</Button>
              <Button variant="primary" onClick={() => editor.focus("end")}>
                {say("Keep writing", "تابع الكتابة")}
              </Button>
            </div>
          ),
        }}
      />
      <Example
        title={say("Components", "المكونات")}
        statusBar
        components={COMPONENTS}
        content={text(
          say(
            "A counter of your own in place of the status bar.",
            "عداد من صنعك مكان شريط الحالة.",
          ),
        )}
      />
      <Example
        title={say("Class names", "أسماء الأصناف")}
        toolbar={["bold", "italic", "link"]}
        classNames={{ editor: "cz-paper", toolbar: "cz-bar", content: "cz-words" }}
        content={text(
          say("Your stylesheet reaches every part by its name.", "أنماطك تصل إلى كل جزء باسمه."),
        )}
      />
      <Example title={say("Words", "الكلمات")} locale={WORDS} />
      <Example
        title={say("Your own block", "كتلة من صنعك")}
        extend={[recipeCard]}
        ui={{
          slash: {
            add: [
              {
                id: "recipeCard",
                feature: "recipeCard",
                title: say("Recipe", "وصفة"),
                icon: "copy",
                group: "page",
                run: (e) => e.commands.insertBlock("recipeCard", { doc: text("") }),
              },
            ],
          },
        }}
        content={build.doc(
          build.p(build.text(say("Tea for two", "شاي لاثنين"))),
          build.node("recipeCard", {
            doc: text(say("Two spoons, four minutes, no sugar.", "ملعقتان، أربع دقائق، بلا سكر.")),
          } as never),
        )}
      />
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
