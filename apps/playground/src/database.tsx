import "@muharrir/styles/muharrir.css";
import { build } from "@muharrir/core";
import { DatabaseBlocks, memoryDatabaseAdapter, type Row, templateData } from "@muharrir/database";
import { Editor } from "@muharrir/react";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

const params = new URLSearchParams(location.search);
const ROWS = Math.max(0, Number(params.get("rows") ?? 0) || 0);

/** A demo adapter: the tasks template, optionally padded to `?rows=N` rows (the 100k-row scroll test). */
function demoAdapter(locale: string): ReturnType<typeof memoryDatabaseAdapter> {
  let n = 0;
  const ids = (): string => `r${++n}`;
  const now = Date.parse("2026-03-10T12:00:00Z");
  const tasks = templateData("tasks", { now, locale, ids });
  const rows: Row[] = tasks.rows.map((r) => ({ ...r, createdAt: now, updatedAt: now }));
  const status = ["todo", "doing", "done"] as const;
  const priority = ["low", "medium", "high"] as const;
  for (let i = 0; i < ROWS; i++)
    rows.push({
      id: ids(),
      order: (rows.length + 1) * 1024,
      createdAt: now,
      updatedAt: now,
      values: {
        name: `Generated task ${i + 1}`,
        status: status[i % 3] ?? "todo",
        priority: priority[(i * 7) % 3] ?? "low",
        estimate: (i % 13) + 1,
        done: i % 5 === 0,
      },
    });
  // `?timed`: the due date carries a time of day and the calendar opens on its week grid (UTC, so tests are stable).
  const withMore = (base: typeof tasks.schema): typeof tasks.schema =>
    params.get("view") === "list" || params.get("view") === "gallery"
      ? {
          ...base,
          views: [
            ...base.views,
            {
              id: "list",
              name: locale === "ar" ? "قائمة" : "List",
              type: "list",
              visibleFields: base.fields.map((f) => f.id),
            },
            {
              id: "gallery",
              name: locale === "ar" ? "معرض" : "Gallery",
              type: "gallery",
              visibleFields: base.fields.map((f) => f.id),
            },
          ],
        }
      : base;
  const schema0 = params.has("timed")
    ? {
        ...tasks.schema,
        fields: tasks.schema.fields.map((f) =>
          f.id === "due" ? ({ ...f, type: "date", includeTime: true } as typeof f) : f,
        ),
        views: tasks.schema.views.map((v) =>
          v.id === "calendar"
            ? { ...v, config: { ...v.config, dateField: "due", mode: "week", timeZone: "UTC" } }
            : v,
        ),
      }
    : tasks.schema;
  // `?timed&zones`: a "Time zone" text field names each event's own zone; the week grid shows its home time.
  const zoned = params.has("timed") && params.has("zones");
  const schema1 = zoned
    ? {
        ...schema0,
        fields: [...schema0.fields, { id: "tz", name: "Time zone", type: "text" } as never],
        views: schema0.views.map((v) =>
          v.id === "calendar" ? { ...v, config: { ...v.config, zoneField: "tz" } } : v,
        ),
      }
    : schema0;
  const schema = withMore(schema1);
  if (params.has("timed")) {
    const slots: Record<number, string | { start: string; end: string }> = {
      0: { start: "2026-03-10T09:00:00.000Z", end: "2026-03-10T10:30:00.000Z" },
      1: { start: "2026-03-10T10:00:00.000Z", end: "2026-03-10T11:00:00.000Z" },
      2: "2026-03-11T14:00:00.000Z",
      3: { start: "2026-03-12T08:30:00.000Z", end: "2026-03-12T09:00:00.000Z" },
      4: "2026-03-11",
      // `?timed&crowd`: a third event in the Mar 10 cluster (09:30 to 10:45), so three events overlap on one day.
      ...(params.has("crowd")
        ? { 5: { start: "2026-03-10T09:30:00.000Z", end: "2026-03-10T10:45:00.000Z" } }
        : {}),
    };
    rows.forEach((r, i) => {
      const slot = slots[i];
      if (slot !== undefined) rows[i] = { ...r, values: { ...r.values, due: slot } };
    });
    if (zoned && rows[1])
      rows[1] = { ...rows[1], values: { ...rows[1].values, tz: "America/New_York" } };
  }
  const crm = templateData("crm", { now, locale, ids });
  // `?relations`: a Projects database linked to Tasks, with a rollup of the estimates (cross-database computed values).
  const link = (from: number, to: number): string[] => rows.slice(from, to).map((r) => r.id);
  const projects = {
    schema: {
      name: locale === "ar" ? "المشاريع" : "Projects",
      fields: [
        { id: "name", name: locale === "ar" ? "الاسم" : "Name", type: "text" },
        {
          id: "tasks",
          name: locale === "ar" ? "المهام" : "Tasks",
          type: "relation",
          target: "tasks",
        },
        {
          id: "hours",
          name: locale === "ar" ? "مجموع الساعات" : "Total hours",
          type: "rollup",
          relation: "tasks",
          field: "estimate",
          fn: "sum",
        },
        {
          id: "count",
          name: locale === "ar" ? "عدد المهام" : "Task count",
          type: "rollup",
          relation: "tasks",
          field: "name",
          fn: "count",
        },
      ],
      views: [
        {
          id: "table",
          name: locale === "ar" ? "الكل" : "All projects",
          type: "table",
          visibleFields: ["name", "tasks", "hours", "count"],
        },
      ],
    } as const,
    rows: [
      {
        id: "p-apollo",
        order: 1,
        createdAt: now,
        updatedAt: now,
        values: { name: "Apollo", tasks: link(0, 3) },
      },
      {
        id: "p-zeus",
        order: 2,
        createdAt: now,
        updatedAt: now,
        values: { name: "Zeus", tasks: link(3, 5) },
      },
      { id: "p-empty", order: 3, createdAt: now, updatedAt: now, values: { name: "Empty" } },
    ] satisfies Row[],
  };
  return memoryDatabaseAdapter({
    clock: () => now,
    ids,
    locale,
    ...(params.has("readonly") ? { can: () => false } : {}),
    databases: {
      tasks: { schema, rows },
      ...(params.has("relations") ? { projects } : {}),
      crm: {
        schema: crm.schema,
        rows: crm.rows.map((r) => ({ ...r, createdAt: now, updatedAt: now })),
      },
    },
  });
}

function App(): React.JSX.Element {
  const [rtl, setRtl] = useState(params.has("rtl"));
  const adapter = useMemo(() => demoAdapter(rtl ? "ar" : "en"), [rtl]);
  const view = params.get("view");
  const content = useMemo(
    () =>
      build.doc(
        build.h(1, build.text(rtl ? "قواعد البيانات" : "Databases in the page")),
        build.p(
          build.text(
            rtl
              ? "الجدول التالي مرتبط بقاعدة البيانات."
              : "The block below is a live view of the host's data.",
          ),
        ),
        build.node("database", { databaseId: "tasks", viewId: view ?? "table" } as never),
        build.p(build.text(rtl ? "نهاية الصفحة." : "A paragraph after the database.")),
        ...(params.has("relations")
          ? [
              build.node("database", { databaseId: "projects", viewId: "table" } as never),
              build.p(build.text("After projects.")),
            ]
          : []),
        ...(params.has("two")
          ? [
              build.node("database", {
                databaseId: "crm",
                viewId: "board",
                showTitle: true,
              } as never),
              build.p(build.text("The end.")),
            ]
          : []),
      ),
    [rtl, view],
  );
  return (
    <Page
      title={rtl ? "قواعد البيانات" : "Databases"}
      dir={rtl ? "rtl" : "ltr"}
      controls={
        <label>
          <input type="checkbox" checked={rtl} onChange={(e) => setRtl(e.target.checked)} /> Arabic
          UI
        </label>
      }
    >
      <section className="pg-section pg-doc" aria-label="Database demo">
        <Editor
          key={rtl ? "ar" : "en"}
          preset="blocks"
          features={{ database: true }}
          locale={rtl ? "ar" : "en"}
          content={content}
          theme="system"
          onReady={(editor) => {
            if (new URLSearchParams(location.search).has("diagnostics")) {
              window.__muharrir = { ...window.__muharrir, ["db"]: editor };
            }
          }}
          toolbar={false}
          statusBar={false}
        >
          <DatabaseBlocks
            adapter={adapter}
            now={Date.parse("2026-03-10T12:00:00Z")}
            {...(params.get("caps") === "off"
              ? {
                  capabilities: {
                    reorderRows: false,
                    reorderFields: false,
                    reorderColumns: false,
                    addRows: false,
                    addFields: false,
                    addColumns: false,
                    createRange: false,
                  },
                }
              : {})}
          />
        </Editor>
      </section>
    </Page>
  );
}

const container = document.getElementById("root");
if (container)
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
