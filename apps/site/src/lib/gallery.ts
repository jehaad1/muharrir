type Both = readonly [en: string, ar: string];

/** The examples page, in groups. `doc` is the guide that explains it. */
export const GALLERY: readonly {
  readonly title: Both;
  readonly demos: readonly { readonly name: string; readonly title: Both; readonly doc?: string }[];
}[] = [
  {
    title: ["Ready to use", "جاهزة للاستخدام"],
    demos: [
      { name: "blocks", title: ["Page of blocks", "صفحة كتل"], doc: "start" },
      { name: "document", title: ["Document", "مستند"], doc: "start" },
      { name: "article", title: ["Article", "مقال"], doc: "start" },
      { name: "comment", title: ["Comment box", "مربع تعليق"], doc: "start" },
      { name: "chat", title: ["Chat", "محادثة"], doc: "chat" },
      { name: "mini", title: ["Short note", "ملاحظة قصيرة"], doc: "start" },
      { name: "inline", title: ["Title", "عنوان"], doc: "start" },
    ],
  },
  {
    title: ["Writing", "الكتابة"],
    demos: [
      { name: "arabic", title: ["Two directions", "اتجاهان"], doc: "arabic" },
      { name: "search", title: ["Find", "البحث"], doc: "search" },
      { name: "tables", title: ["Tables", "الجداول"], doc: "tables" },
      { name: "database", title: ["Database", "قاعدة بيانات"], doc: "databases" },
      { name: "media", title: ["Pictures and files", "الصور والملفات"], doc: "media" },
      { name: "ai", title: ["AI", "الذكاء الاصطناعي"], doc: "ai" },
    ],
  },
  {
    title: ["Working together", "العمل معًا"],
    demos: [
      { name: "collab", title: ["Two writers", "كاتبان"], doc: "collaboration" },
      { name: "comments", title: ["Comments", "التعليقات"], doc: "comments" },
      { name: "versions", title: ["Version history", "سجل النسخ"], doc: "versions" },
    ],
  },
  {
    title: ["Making it yours", "تخصيصه"],
    demos: [
      { name: "styling", title: ["Colors and type", "الألوان والخطوط"], doc: "styling" },
      { name: "custom-block", title: ["Your own block", "كتلة من صنعك"], doc: "custom-block" },
      {
        name: "markdown",
        title: ["Markdown, HTML and JSON", "Markdown وHTML وJSON"],
        doc: "import-export",
      },
      { name: "readonly", title: ["Read only", "للقراءة فقط"], doc: "features" },
      { name: "static", title: ["Without an editor", "دون محرّر"], doc: "ssr" },
    ],
  },
];
