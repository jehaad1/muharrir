type Both = readonly [en: string, ar: string];

const FREE: Both = ["MIT", "MIT"];
const COPYLEFT: Both = ["GPL-3.0 or a paid license", "GPL-3.0 أو رخصة مدفوعة"];
const PLAN: Both = ["Paid plan", "باشتراك مدفوع"];

/** Read on the projects' own pages and npm packages on December 23, 2026 (see `/compare/`). */
export const COMPARE: readonly { readonly what: Both; readonly cells: readonly Both[] }[] = [
  { what: ["Editor", "المحرّر"], cells: [FREE, ["MPL-2.0", "MPL-2.0"], FREE] },
  { what: ["Comments", "التعليقات"], cells: [FREE, ["MPL-2.0", "MPL-2.0"], PLAN] },
  { what: ["AI editing", "التحرير بالذكاء الاصطناعي"], cells: [FREE, COPYLEFT, PLAN] },
  { what: ["Word files", "ملفات Word"], cells: [FREE, COPYLEFT, PLAN] },
];
