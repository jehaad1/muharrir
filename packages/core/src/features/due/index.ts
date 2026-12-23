import {
  type DocRange,
  type LazyChunk,
  lazyChunk,
  lazyMarkPlugin,
} from "../../internal/lazy-marks.ts";
import {
  type CommandProps,
  DecorationSet,
  type EditorState,
  KernelMarkBuilder,
  type MarkType,
  mergeAttributes,
  Plugin,
  PluginKey,
  runCommand,
} from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import { formatDateValue, localDate } from "../inline/date-text.ts";
import type { DueUi } from "./labels.ts";
import type { DueRow } from "./rows.ts";
import type { DueSettings } from "./scan.ts";

/** Attributes of the `due` mark: the resolved day (and time) and the words it was written as. */
export interface DueAttrs {
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` in local wall time, fixed when the words were written. */
  readonly date: string;
  /** The words after the `@` as typed ("tue 5pm", "بكرة"); older documents stored the day here. */
  readonly raw: string;
}

/** Options of the due feature. */
export interface DueOptions {
  /** The clock (tests and hosts with a server clock); `null` = the device's. */
  readonly now: (() => Date) | null;
  /**
   * The words a due chip shows for its value ("Tomorrow", "Tue, 5 PM", "بكرة"; the value carries the time when there is
   * one); `null` shows the text as typed. The text stays as typed (Markdown and undo see it), the chip keeps
   * `<time datetime>`, and a copy pasted elsewhere reads the label. Call `refreshDue()` when the answer changes.
   */
  readonly label: ((date: string, raw: string) => string) | null;
  /**
   * Turn words that cannot be read another way ("tomorrow", "next tue", "5pm", "بكرة") into chips on checklist items
   * without an `@`; a getter lets a host's setting change it live. Default `true`.
   */
  readonly autoDetect: boolean | (() => boolean);
  /** First day of the week (0 Sunday to 6 Saturday) for "next week"; `null` = Sunday. */
  readonly weekStart: number | null;
  /** Working days, for "weekend"; `null` = the language's (Arabic Sunday to Thursday, else Monday to Friday). */
  readonly workweek: readonly number[] | null;
  /** How "12/10" reads; `null` = the locale's when it has a region, else both days are offered (never a guess). */
  readonly dateOrder: "dmy" | "mdy" | null;
  /**
   * The locale dates are written in by the `@` menu and the date popover, with the reader's digits and calendar
   * ("ar-u-nu-arab"); a getter follows a setting live. `null` = the editor's language.
   */
  readonly dateLocale: string | (() => string) | null;
}

const VALUE = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/;
/** The due plugin's key (its state: labels, the chip just made, dismissed words). */
export const uiKey: PluginKey<DueUi> = new PluginKey<DueUi>("muharrirDueUi");
const EMPTY: DueUi = { labels: DecorationSet.empty, made: null, dismissed: [] };

/**
 * The due chunk, fetched on the first `@` (or with the editor when chips are labeled or found without `@`).
 *
 * @example
 * await dueScan.load();
 * @since 1.0.0
 */
export const dueScan: LazyChunk<typeof import("./scan.ts")> = /* @__PURE__ */ lazyChunk(
  () => import("./scan.ts"),
);

/** The due plugin: labels, the chip just made, dismissed words, keys and the `@` menu rows (all in the chunk). */
export class DuePlugin extends Plugin<DueUi> {
  readonly rows: (query: string | null) => DueRow[] | null;
  constructor(
    type: MarkType,
    label: ((date: string, raw: string) => string) | null,
    load: boolean,
    rows: (query: string | null) => DueRow[] | null,
    s: DueSettings,
  ) {
    super({
      key: uiKey,
      state: {
        init: (_config, state) => dueScan.peek()?.initUi(state, type, label, s) ?? EMPTY,
        apply: (tr, ui, old) =>
          dueScan.peek()?.applyUi(tr, ui, old, type, label, tr.getMeta(uiKey) === true, s) ?? ui,
      },
      view(view) {
        if (load && !dueScan.peek())
          dueScan.load().then(
            () => {
              if (!view.isDestroyed)
                view.dispatch(view.state.tr.setMeta(uiKey, true).setMeta("addToHistory", false));
            },
            () => undefined, // offline: chips show their text as typed
          );
        return {};
      },
      props: {
        decorations: (state) => uiKey.getState(state)?.labels,
        handleKeyDown: (view, event) =>
          dueScan.peek()?.dueKeys(view, event, type, uiKey.getState(view.state)) ?? false,
      },
    });
    this.rows = rows;
  }
}

/**
 * The `@` menu's due rows for the words typed after it on a checklist item (a preview of what they mean, then quick
 * picks); `null` while the due chunk is on its way (`loadDue()`), or when the editor has no due dates.
 *
 * @example
 * dueMenuRows(editor.tiptap.state, "tue 5pm"); // [{ label: "Tuesday", detail: "Tue, Dec 8, 5:00 PM", … }]
 * @since 1.0.0
 */
export function dueMenuRows(state: EditorState, query: string): readonly DueRow[] | null {
  const plugin = uiKey.get(state);
  return plugin instanceof DuePlugin ? plugin.rows(query) : null;
}

/**
 * The date popover's tiles (Today, Tomorrow, Weekend, Next week, in that order), each on its own day, with its date
 * as `detail`;
 * `null` while the due chunk is on its way. The `@` menu keeps its own list (`dueMenuRows`).
 *
 * @example
 * dueQuickPicks(editor.tiptap.state)?.map((r) => r.id); // ["due-today", "due-tomorrow", "due-weekend", "due-nextWeek"]
 * @since 1.0.0
 */
export function dueQuickPicks(state: EditorState): readonly DueRow[] | null {
  const plugin = uiKey.get(state);
  return plugin instanceof DuePlugin ? plugin.rows(null) : null;
}

/**
 * Fetch the due chunk (the `@` menu's rows, the date popover's picks).
 *
 * @example
 * await loadDue();
 * @since 1.0.0
 */
export const loadDue = (): Promise<unknown> => dueScan.load();

const dueKey = new PluginKey<readonly DocRange[] | null>("muharrirDue");

/** Words on one line, spaces collapsed. */
const oneLine = (text: string): string => text.replace(/\s+/gu, " ").trim();

const sanitizeDue = (a: Readonly<Record<string, unknown>>): Record<string, unknown> | null => {
  const date = typeof a["date"] === "string" && VALUE.test(a["date"]) ? a["date"] : null;
  return date ? { date, raw: typeof a["raw"] === "string" ? a["raw"].slice(0, 64) : "" } : null;
};

/**
 * Due dates on checklist items: "@tomorrow", "@tue 5pm", "@بكرة", "@الخميس ٥ العصر" (and, without `@`, words that can
 * only be a date) become a `due` mark once the words are finished. The value is fixed when written.
 */
export const due: FeatureDefinition<"due", DueOptions> = /* @__PURE__ */ defineFeature<
  "due",
  DueOptions
>({
  id: "due",
  group: "mark",
  requires: ["taskList"],
  marks: ["due"],
  options: {
    now: null,
    label: null,
    autoDetect: true,
    weekStart: null,
    workweek: null,
    dateOrder: null,
    dateLocale: null,
  },
  keymap: {
    dueToday: {
      keys: ["Mod-Alt-d"],
      description: "Make the checklist item due today",
      command: "insertDue",
    },
  },
  agent: {
    description: "A due date on a checklist item, written as @words (@tomorrow, @tue 5pm).",
    attrs: { date: "YYYY-MM-DD[THH:mm]", raw: "the words after @" },
  },
  fidelity: [{ format: "markdown", drops: ["date"] }],
  sanitize: { marks: { due: sanitizeDue } },
  extensions: (ctx) => {
    const o = ctx.options;
    const now = (): Date => o.now?.() ?? new Date();
    const show = (date: string): string =>
      `${formatDateValue(date.slice(0, 10), false, { locale: ctx.lang }) ?? date} ${date.slice(11)}`.trim();
    const settings = (type: MarkType): DueSettings => ({
      type,
      now,
      lang: ctx.lang,
      auto: o.autoDetect,
      dateLocale: o.dateLocale,
      weekStart: o.weekStart,
      workweek: o.workweek,
      order: o.dateOrder,
      dismissed: (state) => uiKey.getState(state)?.dismissed ?? [],
    });
    return [
      KernelMarkBuilder.create({
        name: "due",
        inclusive: false,
        // Only marks this editor has (`due` without `tag` is valid); itself too, as without `excludes`.
        excludes: ["due", "link", "tag"].filter((n) => n === "due" || ctx.enabled.has(n)).join(" "),
        addAttributes() {
          return {
            date: {
              default: "",
              parseHTML: (el: HTMLElement) => el.getAttribute("datetime") ?? "",
              renderHTML: (attrs: Record<string, unknown>) => {
                const date = String(attrs["date"] ?? "");
                return { datetime: date, title: show(date) };
              },
            },
            raw: {
              default: "",
              parseHTML: (el: HTMLElement) =>
                el.getAttribute("data-raw") ?? (el.textContent ?? "").replace(/^@/, ""),
              // `auto`: the token reads in its own words' direction ("@بكرة" right to left, a date left to right).
              renderHTML: (attrs: Record<string, unknown>) => ({
                "data-raw": String(attrs["raw"] ?? ""),
                dir: "auto",
              }),
            },
          };
        },
        // A copy pasted elsewhere reads the host's label ("Tue, 5 PM"); the editor's own clipboard keeps the chip.
        extendMarkSchema: (extension: { name: string }): Record<string, unknown> => {
          const label = o.label;
          return extension.name === "due" && label
            ? {
                muharrirText: (mark: { attrs: Record<string, unknown> }) =>
                  label(String(mark.attrs["date"] ?? ""), String(mark.attrs["raw"] ?? "")),
              }
            : {};
        },
        parseHTML: () => [{ tag: "time.muharrir-due[datetime]" }],
        renderHTML: ({ HTMLAttributes }) => [
          "time",
          mergeAttributes(HTMLAttributes, { class: "muharrir-due" }),
          0,
        ],
        renderMarkdown: (node, h) => h.renderChildren(node),
        addCommands() {
          const type = this.type;
          return {
            insertDue:
              (attrs?: { date?: string; raw?: string; text?: string }) =>
              ({ state, chain }: CommandProps) => {
                const { $from } = state.selection;
                if ($from.node(-1)?.type.name !== "taskItem") return false;
                const date = attrs?.date && VALUE.test(attrs.date) ? attrs.date : localDate(now());
                // The words as picked ("@tomorrow"), stored as `raw` too, so the chip reads whole.
                const raw = oneLine((attrs?.text ?? attrs?.raw ?? date).replace(/^@/, "")) || date;
                const before = state.doc.textBetween(
                  Math.max($from.start(), $from.pos - 1),
                  $from.pos,
                  "",
                  "￼",
                );
                return chain()
                  .insertContent([
                    ...(/\S/u.test(before) ? [{ type: "text", text: " " }] : []),
                    {
                      type: "text",
                      text: `@${raw}`,
                      marks: [{ type: "due", attrs: { date, raw } }],
                    },
                    { type: "text", text: " " },
                  ])
                  .run();
              },
            updateDue:
              (attrs: { at: number; date: string | null }) =>
              ({ state, dispatch }: CommandProps) => {
                const tr = dueScan.peek()?.rewriteDue(state, attrs.at, attrs.date, type);
                if (!tr) return false;
                dispatch?.(tr);
                return true;
              },
            refreshDue:
              () =>
              ({ tr }: CommandProps) => {
                tr.setMeta(uiKey, true).setMeta("addToHistory", false);
                return true;
              },
          };
        },
        addKeyboardShortcuts() {
          return { "Mod-Alt-d": () => runCommand(this.editor, "insertDue") };
        },
        addProseMirrorPlugins() {
          const type = this.type;
          const s = settings(type);
          const rows = (query: string | null): DueRow[] | null => {
            const m = dueScan.peek();
            return m ? m.menuRows(query, s) : null;
          };
          return [
            lazyMarkPlugin(dueKey, "@", dueScan, (m) => m.dueScanner(s)),
            new DuePlugin(type, o.label, o.label !== null || o.autoDetect !== false, rows, s),
          ];
        },
      }),
    ];
  },
});
