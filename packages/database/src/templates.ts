import type { DatabaseTemplate } from "./adapter.ts";
import type { DatabaseSchema, Field, Row, SelectOption, View } from "./model.ts";

/** A starter database: schema + sample rows. */
export interface TemplateData {
  readonly schema: DatabaseSchema;
  readonly rows: readonly Omit<Row, "createdAt" | "updatedAt">[];
}

const EN = {
  tasks: [
    "Tasks",
    "Name",
    "Status",
    "Priority",
    "Due",
    "Estimate (h)",
    "Tags",
    "Done",
    "Late?",
    "To do",
    "In progress",
    "Done",
    "Low",
    "Medium",
    "High",
    "All tasks",
    "Board",
    "Calendar",
    "Timeline",
    "Chart",
  ],
  crm: [
    "Contacts",
    "Name",
    "Company",
    "Email",
    "Stage",
    "Value",
    "Last contact",
    "Lead",
    "Qualified",
    "Won",
    "Lost",
    "People",
    "Pipeline",
    "Gallery",
  ],
  blank: ["Untitled", "Name", "Table"],
} as const;
const AR = {
  tasks: [
    "المهام",
    "الاسم",
    "الحالة",
    "الأولوية",
    "الموعد",
    "التقدير (ساعة)",
    "الوسوم",
    "منجزة",
    "متأخرة؟",
    "للإنجاز",
    "قيد التنفيذ",
    "منجزة",
    "منخفضة",
    "متوسطة",
    "عالية",
    "كل المهام",
    "لوحة",
    "تقويم",
    "جدول زمني",
    "مخطط",
  ],
  crm: [
    "جهات الاتصال",
    "الاسم",
    "الشركة",
    "البريد",
    "المرحلة",
    "القيمة",
    "آخر تواصل",
    "عميل محتمل",
    "مؤهل",
    "مكتسب",
    "مفقود",
    "الأشخاص",
    "المسار",
    "معرض",
  ],
  blank: ["بدون عنوان", "الاسم", "جدول"],
} as const;

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString().slice(0, 10);
const opt = (id: string, label: string, color: SelectOption["color"]): SelectOption => ({
  id,
  label,
  color,
});
const base = (
  id: string,
  name: string,
  visible: readonly string[],
  type: View["type"],
  extra: Partial<View> = {},
): View => ({ id, name, type, visibleFields: visible, ...extra });

/**
 * Starter databases for the slash menu (`tasks`, `crm`, `blank`). Dates are relative to `now`, so a demo always
 * shows "due tomorrow" and one overdue item. `ids` supplies row ids (adapters pass their generator).
 *
 * @example
 * const { schema, rows } = templateData("tasks", { now: Date.now(), locale: "ar", ids: () => crypto.randomUUID() });
 * @since 1.0.0
 */
export function templateData(
  template: DatabaseTemplate,
  opts: { readonly now: number; readonly locale?: string; readonly ids: () => string },
): TemplateData {
  const ar = opts.locale?.startsWith("ar") === true;
  const row = (values: Row["values"], i: number): Omit<Row, "createdAt" | "updatedAt"> => ({
    id: opts.ids(),
    values,
    order: (i + 1) * 1024,
  });
  if (template === "blank") {
    const t = ar ? AR.blank : EN.blank;
    const fields: Field[] = [{ id: "name", name: t[1], type: "text" }];
    return {
      schema: { name: t[0], fields, views: [base("table", t[2], ["name"], "table")] },
      rows: [row({}, 0), row({}, 1), row({}, 2)],
    };
  }
  if (template === "crm") {
    const t = ar ? AR.crm : EN.crm;
    const fields: Field[] = [
      { id: "name", name: t[1], type: "text" },
      { id: "company", name: t[2], type: "text" },
      { id: "email", name: t[3], type: "email" },
      {
        id: "stage",
        name: t[4],
        type: "select",
        options: [
          opt("lead", t[7], "gray"),
          opt("qualified", t[8], "blue"),
          opt("won", t[9], "green"),
          opt("lost", t[10], "red"),
        ],
      },
      {
        id: "value",
        name: t[5],
        type: "number",
        format: "currency",
        currency: "USD",
        precision: 0,
      },
      { id: "last", name: t[6], type: "date" },
    ];
    const all = fields.map((f) => f.id);
    const views = [
      base("table", t[11], all, "table"),
      base("board", t[12], all, "board", { group: { field: "stage" } }),
      base("gallery", t[13], ["name", "company", "stage"], "gallery"),
    ];
    const n = opts.now;
    return {
      schema: { name: t[0], fields, views },
      rows: [
        row(
          {
            name: "Layla Haddad",
            company: "Nour Labs",
            email: "layla@example.com",
            stage: "qualified",
            value: 12000,
            last: iso(n - 3 * DAY),
          },
          0,
        ),
        row(
          {
            name: "Omar Said",
            company: "Zahra Co.",
            email: "omar@example.com",
            stage: "lead",
            value: 4500,
            last: iso(n - 9 * DAY),
          },
          1,
        ),
        row(
          {
            name: "Sara Khan",
            company: "Atlas",
            email: "sara@example.com",
            stage: "won",
            value: 30000,
            last: iso(n - 1 * DAY),
          },
          2,
        ),
        row(
          {
            name: "Yusuf Amin",
            company: "Bayt",
            email: "yusuf@example.com",
            stage: "lost",
            value: 800,
            last: iso(n - 30 * DAY),
          },
          3,
        ),
      ],
    };
  }
  const t = ar ? AR.tasks : EN.tasks;
  const fields: Field[] = [
    { id: "name", name: t[1], type: "text" },
    {
      id: "status",
      name: t[2],
      type: "select",
      options: [
        opt("todo", t[9], "gray"),
        opt("doing", t[10], "blue"),
        opt("done", t[11], "green"),
      ],
    },
    {
      id: "priority",
      name: t[3],
      type: "select",
      options: [
        opt("low", t[12], "gray"),
        opt("medium", t[13], "orange"),
        opt("high", t[14], "red"),
      ],
    },
    { id: "due", name: t[4], type: "date" },
    { id: "estimate", name: t[5], type: "number", precision: 1 },
    {
      id: "tags",
      name: t[6],
      type: "multiSelect",
      options: [
        opt("design", ar ? "تصميم" : "Design", "purple"),
        opt("eng", ar ? "هندسة" : "Engineering", "blue"),
        opt("ops", ar ? "عمليات" : "Ops", "yellow"),
      ],
    },
    { id: "done", name: t[7], type: "checkbox" },
    {
      id: "late",
      name: t[8],
      type: "formula",
      resultType: "text",
      // `if` reads only the branch it takes, so a row without a due date is simply not late.
      expression: `if(or(prop("${t[7]}"), empty(prop("${t[4]}"))), "", if(dateBetween(prop("${t[4]}"), today(), "days") < 0, "${t[8].replace(/[?؟]/u, "")}", ""))`,
    },
  ];
  const all = fields.map((f) => f.id);
  const views = [
    base("table", t[15], all, "table", {
      sort: [{ field: "due", dir: "asc" }],
      summary: { estimate: "sum" },
    }),
    base("board", t[16], ["name", "priority", "due"], "board", { group: { field: "status" } }),
    base("calendar", t[17], ["name"], "calendar", { config: { dateField: "due" } }),
    base("timeline", t[18], ["name"], "timeline", {
      config: { startField: "due", endField: "due" },
    }),
    base("chart", t[19], ["status"], "chart", {
      config: { kind: "bar", x: "status", agg: "count" },
    }),
  ];
  const n = opts.now;
  return {
    schema: { name: t[0], fields, views },
    rows: [
      row(
        {
          name: ar ? "كتابة المواصفات" : "Write the spec",
          status: "done",
          priority: "high",
          due: iso(n - 4 * DAY),
          estimate: 3,
          tags: ["eng"],
          done: true,
        },
        0,
      ),
      row(
        {
          name: ar ? "تصميم الشاشة الرئيسية" : "Design the home screen",
          status: "doing",
          priority: "medium",
          due: iso(n + 1 * DAY),
          estimate: 6,
          tags: ["design"],
        },
        1,
      ),
      row(
        {
          name: ar ? "إعداد خط النشر" : "Set up the deploy pipeline",
          status: "todo",
          priority: "high",
          due: iso(n - 1 * DAY),
          estimate: 4,
          tags: ["eng", "ops"],
        },
        2,
      ),
      row(
        {
          name: ar ? "مراجعة إمكانية الوصول" : "Accessibility review",
          status: "todo",
          priority: "medium",
          due: iso(n + 6 * DAY),
          estimate: 2.5,
          tags: ["design", "eng"],
        },
        3,
      ),
      row(
        {
          name: ar ? "كتابة ملاحظات الإصدار" : "Write release notes",
          status: "todo",
          priority: "low",
          due: iso(n + 10 * DAY),
          estimate: 1,
        },
        4,
      ),
      row(
        {
          name: ar ? "مراجعة الأسعار" : "Review pricing",
          status: "doing",
          priority: "low",
          estimate: 2,
          tags: ["ops"],
        },
        5,
      ),
    ],
  };
}
