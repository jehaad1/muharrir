import { KernelNodeBuilder } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Block equation attributes. */
export interface MathBlockAttrs {
  readonly id: string | null;
  readonly latex: string;
}
/** Inline equation attributes. */
export interface MathInlineAttrs {
  readonly latex: string;
}

/** Math options. */
export interface MathOptions {
  /**
   * Render TeX into `target` (e.g. with KaTeX). Return `false` to fall back to the plain `<code>` source.
   * The editor ships no renderer: without one an equation shows its source. A renderer that loads later fires
   * `muharrir:math-ready` on the document when it is there.
   */
  readonly render: ((latex: string, display: boolean, target: HTMLElement) => boolean) | null;
}

/** Longest accepted formula (characters); longer input is truncated by the sanitizer. */
export const MAX_LATEX = 20_000;

const clean = (a: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
  ...a,
  latex: typeof a["latex"] === "string" ? a["latex"].slice(0, MAX_LATEX) : "",
});

/** Fired on the document when a lazily loaded renderer (KaTeX) becomes ready, so every equation paints itself again. */
export const MATH_READY_EVENT = "muharrir:math-ready";

type MathViewProps = {
  node: { attrs: Record<string, unknown>; type: unknown };
  getPos: () => number | undefined;
  editor: {
    options: { element?: HTMLElement | null };
    isEditable: boolean;
    view: {
      state: {
        doc: { nodeAt(pos: number): { attrs: Record<string, unknown> } | null };
        tr: unknown;
      };
      dispatch(tr: unknown): void;
      focus(): void;
    };
  };
};

/**
 * An equation: the rendered formula (the host's renderer, or the TeX source when there is none), and, while it is
 * being edited, a TeX field under it with a live preview. A click (or Enter on a selected equation) opens the field; a new,
 * empty equation opens it at once. Enter finishes (Shift+Enter is a new line in a block equation), Escape puts the
 * formula back as it was, leaving the field keeps what was typed. The change is one undo step.
 */
function mathView(render: MathOptions["render"], display: boolean, labels: MathLabels) {
  return (props: MathViewProps) => {
    const doc = props.editor.options.element?.ownerDocument ?? globalThis.document;
    const dom = doc.createElement(display ? "div" : "span");
    dom.className = "muharrir-math";
    dom.contentEditable = "false";
    const out = doc.createElement(display ? "div" : "span");
    out.className = "muharrir-math__out";
    dom.append(out);
    let attrs = props.node.attrs;
    let field: HTMLTextAreaElement | null = null;
    let panel: HTMLElement | null = null;
    let offKey: (() => void) | null = null;

    const paint = (target: HTMLElement, latex: string): void => {
      target.replaceChildren();
      let ok = false;
      if (render && latex !== "") {
        try {
          ok = render(latex, display, target);
        } catch {
          ok = false;
        }
      }
      if (!ok) {
        target.replaceChildren();
        const code = doc.createElement("code");
        if (latex === "") {
          code.className = "muharrir-math__empty";
          code.textContent = labels.empty;
        } else code.textContent = latex;
        target.append(code);
      }
    };
    const repaint = (): void => {
      const latex = field ? field.value : String(attrs["latex"] ?? "");
      dom.dataset["latex"] = String(attrs["latex"] ?? "");
      paint(out, latex);
    };

    const commit = (latex: string): void => {
      const pos = props.getPos();
      if (typeof pos !== "number") return;
      const view = props.editor.view;
      const cur = view.state.doc.nodeAt(pos);
      if (!cur || String(cur.attrs["latex"] ?? "") === latex) return;
      const tr = (
        view.state.tr as {
          setNodeMarkup(p: number, t: undefined, a: Record<string, unknown>): unknown;
        }
      ).setNodeMarkup(pos, undefined, { ...cur.attrs, latex: latex.slice(0, MAX_LATEX) });
      view.dispatch(tr);
    };
    const close = (keep: boolean): void => {
      if (!field || !panel) return;
      const value = field.value;
      const f = field;
      field = null;
      panel.remove();
      panel = null;
      dom.classList.remove("is-editing");
      if (keep) commit(value);
      repaint();
      if (f === doc.activeElement || !doc.activeElement || doc.activeElement === doc.body)
        props.editor.view.focus();
    };
    const open = (): void => {
      if (field || !props.editor.isEditable) return;
      dom.classList.add("is-editing");
      panel = doc.createElement(display ? "div" : "span");
      panel.className = "muharrir-math__edit";
      const ta = doc.createElement("textarea");
      ta.className = "muharrir-math__field";
      ta.dir = "ltr";
      ta.spellcheck = false;
      ta.rows = display ? 2 : 1;
      ta.value = String(attrs["latex"] ?? "");
      ta.placeholder = labels.placeholder;
      ta.setAttribute("aria-label", labels.placeholder);
      const hint = doc.createElement("span");
      hint.className = "muharrir-math__hint";
      hint.textContent = display ? labels.hintBlock : labels.hint;
      panel.append(ta, hint);
      dom.append(panel);
      field = ta;
      // Grows with its lines (counted, never measured), so a long formula stays in view.
      const grow = (): void => {
        ta.rows = Math.max(display ? 2 : 1, Math.min(12, ta.value.split("\n").length));
      };
      ta.addEventListener("input", () => {
        grow();
        repaint();
      });
      ta.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          if (field) field.value = String(attrs["latex"] ?? "");
          close(false);
        } else if (e.key === "Enter" && !(display && e.shiftKey)) {
          e.preventDefault();
          close(true);
        }
      });
      ta.addEventListener("blur", () => close(true));
      grow();
      repaint();
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    };

    dom.addEventListener("mousedown", (e) => {
      if (field && panel?.contains(e.target as Node)) return;
      if (!props.editor.isEditable) return;
      e.preventDefault();
      open();
    });
    doc.addEventListener(MATH_READY_EVENT, repaint);
    repaint();
    // A brand new, empty equation opens for typing straight away.
    if (String(attrs["latex"] ?? "") === "" && props.editor.isEditable) queueMicrotask(open);

    return {
      dom,
      update(node: { type: unknown; attrs: Record<string, unknown> }) {
        if (node.type !== props.node.type) return false;
        attrs = node.attrs;
        if (!field) repaint();
        return true;
      },
      // Selected with the keyboard, Enter opens the formula for editing (as a click does).
      selectNode() {
        dom.classList.add("ProseMirror-selectednode");
        const root = (props.editor.view as unknown as { dom: HTMLElement }).dom;
        offKey?.();
        const onKey = (e: KeyboardEvent): void => {
          if (
            e.key !== "Enter" ||
            e.isComposing ||
            e.shiftKey ||
            e.metaKey ||
            e.ctrlKey ||
            e.altKey
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          open();
        };
        root.addEventListener("keydown", onKey, true);
        offKey = () => root.removeEventListener("keydown", onKey, true);
      },
      deselectNode() {
        dom.classList.remove("ProseMirror-selectednode");
        offKey?.();
        offKey = null;
      },
      // Keys and clicks inside the TeX field belong to the field, not to the document.
      stopEvent: (event: Event) =>
        !!panel && event.target instanceof Node && panel.contains(event.target),
      ignoreMutation: () => true,
      destroy() {
        doc.removeEventListener(MATH_READY_EVENT, repaint);
        offKey?.();
      },
    };
  };
}

/** Words the equation editor shows, in the editor's language. */
export interface MathLabels {
  readonly placeholder: string;
  readonly empty: string;
  readonly hint: string;
  readonly hintBlock: string;
}

/** Pull TeX out of a KaTeX/MathJax rendering pasted from the web. */
function latexOf(el: HTMLElement): string | false {
  const own = el.getAttribute("data-latex");
  if (own !== null) return own;
  const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
  return annotation?.textContent ?? false;
}

const labelsOf = (t: { t(key: string): string }): MathLabels => ({
  placeholder: t.t("math.placeholder"),
  empty: t.t("math.empty"),
  hint: t.t("math.hint"),
  hintBlock: t.t("math.hintBlock"),
});

/** Equations: block (`$$…$$`) and inline (`$…$`). Rendering (KaTeX) is lazy and lives in the UI layer. */
export const math: FeatureDefinition<"math", MathOptions> = /* @__PURE__ */ defineFeature({
  id: "math",
  group: "inline",
  nodes: ["mathBlock", "mathInline"],
  options: { render: null },
  blockAttrs: { types: ["mathBlock"], keys: ["id"] },
  agent: {
    description: "TeX equations (block and inline). Attribute `latex` holds the formula.",
    attrs: { latex: "TeX source without delimiters" },
  },
  sanitize: { nodes: { mathBlock: clean, mathInline: clean } },
  extensions: (ctx) => [
    KernelNodeBuilder.create({
      name: "mathBlock",
      group: "block",
      atom: true,
      selectable: true,
      addAttributes() {
        return {
          latex: {
            default: "",
            parseHTML: (el: HTMLElement) => latexOf(el) || "",
            renderHTML: () => ({}),
          },
        };
      },
      addNodeView() {
        return mathView(ctx.options.render, true, labelsOf(ctx.t)) as never;
      },
      parseHTML: () => [
        { tag: "div.muharrir-math" },
        {
          tag: "span.katex-display",
          getAttrs: (el) => (latexOf(el as HTMLElement) === false ? false : null),
        },
      ],
      renderHTML: ({ node, HTMLAttributes }) => [
        "div",
        {
          ...HTMLAttributes,
          class: "muharrir-math",
          "data-latex": String(node.attrs["latex"] ?? ""),
        },
        ["code", {}, String(node.attrs["latex"] ?? "")],
      ],
      markdownTokenName: "mathBlock",
      markdownTokenizer: {
        name: "mathBlock",
        level: "block",
        start: (src: string) => src.search(/^\$\$/m),
        tokenize: (src: string) => {
          const match =
            /^\$\$[ \t]*\n([\s\S]+?)\n\$\$[ \t]*(?:\n|$)/.exec(src) ??
            /^\$\$([^\n]+?)\$\$[ \t]*(?:\n|$)/.exec(src);
          return match
            ? { type: "mathBlock", raw: match[0], text: (match[1] ?? "").trim() }
            : undefined;
        },
      },
      parseMarkdown: (token, helpers) =>
        helpers.createNode("mathBlock", { latex: token.text ?? "" }),
      renderMarkdown: (node) => `$$\n${String(node.attrs?.["latex"] ?? "")}\n$$`,
    }),
    KernelNodeBuilder.create({
      name: "mathInline",
      group: "inline",
      inline: true,
      atom: true,
      selectable: true,
      addAttributes() {
        return {
          latex: {
            default: "",
            parseHTML: (el: HTMLElement) => latexOf(el) || "",
            renderHTML: () => ({}),
          },
        };
      },
      addNodeView() {
        return mathView(ctx.options.render, false, labelsOf(ctx.t)) as never;
      },
      parseHTML: () => [
        { tag: "span.muharrir-math" },
        {
          tag: "span.katex",
          getAttrs: (el) => (latexOf(el as HTMLElement) === false ? false : null),
        },
      ],
      renderHTML: ({ node, HTMLAttributes }) => [
        "span",
        {
          ...HTMLAttributes,
          class: "muharrir-math",
          "data-latex": String(node.attrs["latex"] ?? ""),
        },
        ["code", {}, String(node.attrs["latex"] ?? "")],
      ],
      renderText: ({ node }) => String(node.attrs["latex"] ?? ""),
      markdownTokenName: "mathInline",
      markdownTokenizer: {
        name: "mathInline",
        level: "inline",
        start: (src: string) => src.indexOf("$"),
        tokenize: (src: string) => {
          const match = /^\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(src);
          return match ? { type: "mathInline", raw: match[0], text: match[1] ?? "" } : undefined;
        },
      },
      parseMarkdown: (token, helpers) =>
        helpers.createNode("mathInline", { latex: token.text ?? "" }),
      renderMarkdown: (node) => `$${String(node.attrs?.["latex"] ?? "")}$`,
    }),
  ],
});
