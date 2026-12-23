import {
  BulletList,
  KernelExtensionBuilder,
  ListItem,
  ListKeymap,
  OrderedList,
  Plugin,
  TaskItem,
  TaskList,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Attributes shared by list containers. */
export interface ListAttrs {
  readonly id: string | null;
  readonly dir: "auto" | "ltr" | "rtl" | null;
}
/** List item attributes. */
export interface ListItemAttrs {
  readonly id: string | null;
  readonly textColor: string | null;
  readonly backgroundColor: string | null;
}
/** Ordered list attributes. */
export interface OrderedListAttrs extends ListAttrs {
  readonly start: number | null;
}
/** Task item attributes. */
export interface TaskItemAttrs {
  readonly id: string | null;
  readonly checked: boolean;
}
/** Task list options. */
export interface TaskListOptions {
  /** Allow nested task items. */
  readonly nested: boolean;
}

/** Shared list item node (`listItem`): paragraph followed by blocks. */
export const listItem: FeatureDefinition<"listItem"> = /* @__PURE__ */ defineFeature({
  id: "listItem",
  group: "list",
  requires: ["paragraph"],
  nodes: ["listItem"],
  blockAttrs: { types: ["listItem"], keys: ["id", "textColor", "backgroundColor"] },
  keymap: {
    split: {
      keys: ["Enter"],
      description: "Split list item",
      command: "splitListItem",
      stage: 4,
      contexts: ["listItem"],
    },
    sink: {
      keys: ["Tab"],
      description: "Indent list item",
      command: "sinkListItem",
      stage: 4,
      contexts: ["listItem"],
    },
    lift: {
      keys: ["Shift-Tab"],
      description: "Outdent list item",
      command: "liftListItem",
      stage: 4,
      contexts: ["listItem"],
    },
  },
  extensions: () => [ListItem, ListKeymap],
});

/** Bulleted list. */
export const bulletList: FeatureDefinition<"bulletList"> = /* @__PURE__ */ defineFeature({
  id: "bulletList",
  group: "list",
  requires: ["listItem"],
  nodes: ["bulletList"],
  blockAttrs: { types: ["bulletList"], keys: ["id", "dir"] },
  agent: { description: "A bulleted list of list items." },
  extensions: () => [BulletList],
});

/** Numbered list. */
export const orderedList: FeatureDefinition<"orderedList"> = /* @__PURE__ */ defineFeature({
  id: "orderedList",
  group: "list",
  requires: ["listItem"],
  nodes: ["orderedList"],
  blockAttrs: { types: ["orderedList"], keys: ["id", "dir"] },
  agent: { description: "A numbered list.", attrs: { start: "first number (default 1)" } },
  sanitize: {
    nodes: {
      orderedList: (a) => {
        const n = Number(a["start"]);
        return { ...a, start: Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? n : 1 };
      },
    },
  },
  extensions: () => [OrderedList],
});

/**
 * A checkbox shows what the document says (EC-LST-13). The task item's node view ticks the box first and then asks the
 * editor to record it; when the editor refuses (a locked block, a mode or a filter that turns the change down) the box
 * would stay ticked beside text that is not, or untick beside text still struck through. Once the node view has had its
 * turn, a box that disagrees with its item is put back.
 */
const taskBoxSync = (): ReturnType<typeof KernelExtensionBuilder.create> =>
  KernelExtensionBuilder.create({
    name: "muharrirTaskBoxSync",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            handleDOMEvents: {
              change(view, event) {
                const box = event.target;
                if (!(box instanceof HTMLInputElement) || box.type !== "checkbox") return false;
                const item = box.closest("li[data-checked]");
                if (!item || !view.dom.contains(item)) return false;
                const recorded = item.getAttribute("data-checked") === "true";
                if (box.checked !== recorded) box.checked = recorded;
                return false;
              },
            },
          },
        }),
      ];
    },
  });

/** Checklist with task items. */
export const taskList: FeatureDefinition<"taskList", TaskListOptions> =
  /* @__PURE__ */ defineFeature({
    id: "taskList",
    group: "list",
    requires: ["paragraph"],
    nodes: ["taskList", "taskItem"],
    options: { nested: true },
    blockAttrs: {
      types: ["taskList", "taskItem"],
      keys: ["id"],
    },
    agent: { description: "A checklist.", attrs: { checked: "boolean on taskItem" } },
    sanitize: { nodes: { taskItem: (a) => ({ ...a, checked: a["checked"] === true }) } },
    extensions: (ctx) => [
      TaskList,
      TaskItem.configure({
        nested: ctx.options.nested,
        // The checkbox is named by the task's own line, in the editor's language (not its sub-tasks run together).
        a11y: {
          checkboxLabel: (node: { firstChild: { textContent: string } | null }) => {
            const own = node.firstChild?.textContent.trim() ?? "";
            return own
              ? ctx.t.t("task.checkbox", { text: own.slice(0, 120) })
              : ctx.t.t("task.checkboxEmpty");
          },
        },
      }),
      taskBoxSync(),
    ],
  });
