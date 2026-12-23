import { KernelNodeBuilder } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";
import type { BlockAttrs } from "../../schema/attrs.ts";
import { databaseView } from "./node-view.ts";

export {
  createDatabaseRegistry,
  type DatabaseCreated,
  type DatabaseCreateInit,
  type DatabaseHost,
  type DatabaseProvider,
  type DatabaseRefAttrs,
  type DatabaseRegistry,
  type DatabaseViewKind,
} from "./registry.ts";

/** Options of the database feature (none yet: databases come from the host's adapter). */
export type DatabaseOptions = Record<string, never>;

/** Database node attributes (a reference; docs/internals/database.md §1). */
export interface DatabaseAttrs extends Pick<BlockAttrs, "id"> {
  readonly databaseId: string | null;
  readonly viewId: string | null;
  readonly height: number | null;
  readonly showTitle: boolean | null;
}

const REF = /^[A-Za-z0-9_.:-]{1,128}$/;
const ref = (v: unknown): string | null => (typeof v === "string" && REF.test(v) ? v : null);

/**
 * A database embedded in the page: a block that references the host's database (`databaseId`) and remembers the
 * active view. Rows are never stored in the document. Needs `<DatabaseBlocks adapter>` from `@muharrir/database` to
 * render views; without it the block shows a placeholder and exports as a reference.
 */
export const database: FeatureDefinition<"database", DatabaseOptions> =
  /* @__PURE__ */ defineFeature({
    id: "database",
    group: "structure",
    nodes: ["database"],
    blockAttrs: { types: ["database"], keys: ["id"] },
    agent: {
      description:
        "A database (table, board, calendar, …) shown from the host's data. Reference only: use query_database to read rows.",
      attrs: {
        databaseId: "id of the host database",
        viewId: "active view id or null",
        height: "fixed height in px or null",
        showTitle: "show the database title",
      },
    },
    fidelity: [{ format: "markdown", drops: ["viewId", "height", "showTitle"] }],
    sanitize: {
      nodes: {
        database: (a) => {
          const h = typeof a["height"] === "number" ? Math.round(a["height"]) : null;
          return {
            ...a,
            databaseId: ref(a["databaseId"]),
            viewId: ref(a["viewId"]),
            height: h !== null && h >= 120 && h <= 4000 ? h : null,
            showTitle: typeof a["showTitle"] === "boolean" ? a["showTitle"] : null,
          };
        },
      },
    },
    extensions: (ctx) => [
      KernelNodeBuilder.create({
        name: "database",
        group: "block",
        atom: true,
        selectable: true,
        // Never natively draggable: a native drag would cancel the pointer streams of the cards / rows inside (the block
        // handle moves the block with its own pointer engine).
        draggable: false,
        isolating: true,
        addAttributes() {
          const data = (name: string, attr: string) => ({
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute(attr),
            renderHTML: (a: Record<string, unknown>) =>
              a[name] !== null && a[name] !== undefined ? { [attr]: String(a[name]) } : {},
          });
          return {
            databaseId: data("databaseId", "data-database-id"),
            viewId: data("viewId", "data-view-id"),
            height: {
              default: null,
              parseHTML: (el: HTMLElement) => {
                const n = Number(el.getAttribute("data-height"));
                return Number.isFinite(n) && n > 0 ? n : null;
              },
              renderHTML: (a: Record<string, unknown>) =>
                typeof a["height"] === "number" ? { "data-height": String(a["height"]) } : {},
            },
            showTitle: {
              default: null,
              parseHTML: (el: HTMLElement) => {
                const v = el.getAttribute("data-show-title");
                return v === null ? null : v === "true";
              },
              renderHTML: (a: Record<string, unknown>) =>
                typeof a["showTitle"] === "boolean"
                  ? { "data-show-title": String(a["showTitle"]) }
                  : {},
            },
          };
        },
        addNodeView() {
          return ((props: Parameters<typeof databaseView>[0]) =>
            databaseView(props, ctx.databases, ctx.t.t("database.label"))) as never;
        },
        parseHTML: () => [{ tag: "section.muharrir-database" }],
        renderHTML: ({ HTMLAttributes }) => [
          "section",
          {
            ...HTMLAttributes,
            class: "muharrir-database",
            role: "group",
            "aria-label": ctx.t.t("database.label"),
          },
        ],
        renderMarkdown: (node) => {
          const id = (node.attrs as Record<string, unknown> | undefined)?.["databaseId"];
          return typeof id === "string"
            ? `[Database](muharrir:database/${encodeURIComponent(id)})`
            : "";
        },
      }),
    ],
  });
