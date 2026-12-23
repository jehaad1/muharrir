import type { JSONObject } from "@muharrir/core";

export type Lang = "en" | "ar";
export interface DemoProps {
  readonly lang: Lang;
  readonly theme: "light" | "dark";
}

type Inline = string | readonly [text: string, ...marks: string[]];
const inline = (parts: readonly Inline[]): JSONObject[] =>
  parts.map(
    (x): JSONObject =>
      typeof x === "string"
        ? { type: "text", text: x }
        : { type: "text", text: x[0], marks: x.slice(1).map((type) => ({ type })) },
  );
export const p = (...parts: Inline[]): JSONObject => ({
  type: "paragraph",
  content: inline(parts),
});
export const h = (level: number, text: string): JSONObject => ({
  type: "heading",
  attrs: { level },
  content: inline([text]),
});
export const doc = (...content: JSONObject[]): JSONObject => ({ type: "doc", content });
const node = (type: string, attrs: JSONObject, ...content: JSONObject[]): JSONObject => ({
  type,
  attrs,
  content,
});
export const task = (checked: boolean, text: string): JSONObject =>
  node("taskItem", { checked }, p(text));
export const table = (rows: readonly (readonly string[])[]): JSONObject => ({
  type: "table",
  content: rows.map((row, i) => ({
    type: "tableRow",
    content: row.map((text) => ({
      type: i === 0 ? "tableHeader" : "tableCell",
      content: [p(text)],
    })),
  })),
});
const list = (type: "bulletList" | "orderedList", ...items: string[]): JSONObject => ({
  type,
  content: items.map((text) => ({ type: "listItem", content: [p(text)] })),
});

/** The page on the first screen: one document in two scripts. */
export const HERO: Record<Lang, JSONObject> = {
  en: doc(
    h(1, "Trip to Jeddah"),
    p(
      "This is a live editor. ",
      ["Select a few words", "bold"],
      ", or type ",
      ["/", "code"],
      " on a new line.",
    ),
    p("نلتقي عند باب مكة الساعة 5:30 مساءً، ثم نمشي إلى البلد."),
    {
      type: "taskList",
      content: [
        task(true, "Book the hotel near Al-Balad"),
        task(false, "Ask نورة about the museum"),
        task(false, "Pack a camera"),
      ],
    },
    table([
      ["Day", "المكان", "Budget"],
      ["Thu", "متحف التيبات", "120 SAR"],
      ["Fri", "كورنيش جدة", "60 SAR"],
    ]),
    p(),
  ),
  ar: doc(
    h(1, "رحلة إلى جدة"),
    p("هذا محرّر حي. ", ["حدّد بضع كلمات", "bold"], "، أو اكتب ", ["/", "code"], " في سطر جديد."),
    p("Meet at Bab Makkah at 5:30 PM, then walk to Al-Balad."),
    {
      type: "taskList",
      content: [
        task(true, "حجز فندق قريب من البلد"),
        task(false, "سؤال Sarah عن المتحف"),
        task(false, "تجهيز الكاميرا"),
      ],
    },
    table([
      ["اليوم", "Place", "الميزانية"],
      ["الخميس", "Tayebat Museum", "120 ريالًا"],
      ["الجمعة", "Jeddah Corniche", "60 ريالًا"],
    ]),
    p(),
  ),
};

/** A document that every preset can open. */
export const LETTER: Record<Lang, JSONObject> = {
  en: doc(
    h(2, "Notes for the first draft"),
    p(
      "The opening is ",
      ["too slow", "bold"],
      ". Start with the harbor, then go back to the house.",
    ),
    node("blockquote", {}, p("Cut the first page. The second one is where the story begins.")),
    list("bulletList", "Rename the captain", "Check the date of the storm"),
    p("Send it back by Thursday."),
  ),
  ar: doc(
    h(2, "ملاحظات على المسودة الأولى"),
    p("البداية ", ["بطيئة", "bold"], ". ابدأ بالميناء ثم ارجع إلى البيت."),
    node("blockquote", {}, p("احذف الصفحة الأولى، فالقصة تبدأ من الثانية.")),
    list("bulletList", "غيّر اسم القبطان", "تأكد من تاريخ العاصفة"),
    p("أعدها قبل الخميس."),
  ),
};

export const ARTICLE: Record<Lang, JSONObject> = {
  en: doc(
    h(1, "How paper reached Baghdad"),
    p(
      "In the eighth century, paper mills opened along the Tigris. Books became ",
      ["cheaper", "italic"],
      ", and a street of booksellers followed.",
    ),
    node("callout", { variant: "info" }, p("Drag the handle in the margin to move a block.")),
    h(2, "The booksellers"),
    p(
      "A warraq copied books, sold paper and often edited what he copied. The Arabic word for that last job is محرّر.",
    ),
    list("orderedList", "Choose the paper", "Copy the text", "Compare it with the original"),
  ),
  ar: doc(
    h(1, "كيف وصل الورق إلى بغداد"),
    p(
      "في القرن الثامن افتُتحت مصانع الورق على ضفاف دجلة، فصارت الكتب ",
      ["أرخص", "italic"],
      "، وظهر سوق للورّاقين.",
    ),
    node("callout", { variant: "info" }, p("اسحب المقبض في الهامش لتنقل أي كتلة.")),
    h(2, "الورّاقون"),
    p(
      "كان الورّاق ينسخ الكتب ويبيع الورق، وكثيرًا ما يحرّر ما ينسخه. ومن هنا جاء اسم محرّر، أو editor بالإنجليزية.",
    ),
    list("orderedList", "اختيار الورق", "نسخ النص", "مقابلته بالأصل"),
  ),
};

export const PRICES: Record<Lang, JSONObject> = {
  en: doc(
    p("Drag a column edge. Hover a row and use the handles to move it. Tab goes to the next cell."),
    table([
      ["Fruit", "Origin", "Price"],
      ["Dates", "Al-Ahsa", "24 SAR"],
      ["Pomegranate", "Taif", "18 SAR"],
      ["Mango", "Jazan", "30 SAR"],
    ]),
    p(),
  ),
  ar: doc(
    p(
      "اسحب حافة العمود لتغيّر عرضه، ومرّر المؤشر على الصف لتظهر مقابض النقل. ومفتاح Tab ينقلك إلى الخلية التالية.",
    ),
    table([
      ["الفاكهة", "المصدر", "السعر"],
      ["تمر", "الأحساء", "24 ريالًا"],
      ["رمان", "الطائف", "18 ريالًا"],
      ["مانجو", "جازان", "30 ريالًا"],
    ]),
    p(),
  ),
};
