import {
  COMMENT_CLICK_META,
  COMMENT_MARK,
  COMMENT_REQUEST_META,
  THREAD_ID,
} from "../../comments/anchors.ts";
import { createCommentsApi } from "../../comments/api.ts";
import {
  KernelMarkBuilder,
  mergeAttributes,
  Plugin,
  PluginKey,
  runCommand,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Attributes of the `comment` mark. */
export interface CommentMarkAttrs {
  readonly threadId: string;
}

const clean = (value: unknown): string | null =>
  typeof value === "string" && THREAD_ID.test(value) ? value : null;

/**
 * Comment anchors: a mark that carries a thread id. Several threads may cover the same text (`excludes: ""`); the
 * thread's content lives in the host's `CommentStore`, never in the document (`docs/internals/collaboration.md §6`). Exports drop it.
 */
export const comment: FeatureDefinition<"comment"> = /* @__PURE__ */ defineFeature({
  id: "comment",
  group: "collab",
  marks: [COMMENT_MARK],
  agent: {
    description: "Anchor of a comment thread (managed by the comments API, not authored directly).",
    attrs: { threadId: "id of the thread in the comment store" },
  },
  keymap: {
    requestComment: {
      keys: ["Mod-Alt-m"],
      description: "Comment on the selection",
      command: "requestComment",
    },
  },
  sanitize: {
    marks: {
      [COMMENT_MARK]: (a) => {
        const threadId = clean(a["threadId"]);
        return threadId ? { threadId } : null;
      },
    },
  },
  fidelity: [
    { format: "markdown", drops: ["comment"] },
    { format: "html", drops: ["comment"] },
    { format: "text", drops: ["comment"] },
  ],
  extensions: (ctx) => {
    ctx.services.provide("comments", createCommentsApi);
    return [
      KernelMarkBuilder.create({
        name: COMMENT_MARK,
        inclusive: false,
        excludes: "",
        addAttributes() {
          return {
            threadId: {
              default: null,
              parseHTML: (el: HTMLElement) => clean(el.getAttribute("data-comment-thread")),
            },
          };
        },
        parseHTML: () => [
          {
            tag: "span[data-comment-thread]",
            getAttrs: (el) =>
              clean((el as HTMLElement).getAttribute("data-comment-thread")) ? {} : false,
          },
        ],
        renderHTML: ({ HTMLAttributes }) => {
          const id = clean(HTMLAttributes["threadId"]);
          return id
            ? ["span", mergeAttributes({ class: "muharrir-comment", "data-comment-thread": id }), 0]
            : ["span", {}, 0];
        },
        renderMarkdown: (node, h) => h.renderChildren(node),
        addCommands() {
          return {
            requestComment:
              () =>
              ({ tr, dispatch }) => {
                if (dispatch) tr.setMeta(COMMENT_REQUEST_META, true);
                return true;
              },
          };
        },
        addKeyboardShortcuts() {
          return { "Mod-Alt-m": () => runCommand(this.editor, "requestComment") };
        },
        addProseMirrorPlugins() {
          return [
            new Plugin({
              key: new PluginKey("muharrirCommentClick"),
              props: {
                // Never consumes the click: the caret still lands; the UI hears about the position.
                handleClick(view, pos, event) {
                  if (event.target instanceof Element && event.target.closest(".muharrir-comment"))
                    view.dispatch(view.state.tr.setMeta(COMMENT_CLICK_META, pos));
                  return false;
                },
              },
            }),
          ];
        },
      }),
    ];
  },
});
