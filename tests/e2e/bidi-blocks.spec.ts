import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { docSurface, ink, rect, tipOf } from "./helpers.ts";

/**
 * EC-BID-05: lists, tables, columns, callouts and toggles in right-to-left. Their markers, borders, chevrons and
 * columns mirror with the page, and a block's own `dir` is honored inside a page that reads the other way. The
 * markers and chevrons are drawn (no box to measure), so they are read from the screenshot of the block.
 */

const shots = ".screenshots/bidi-blocks";
mkdirSync(shots, { recursive: true });

/** Light and dark screenshots of the surface, for the design review (`.screenshots/bidi-blocks`). */
async function shoot(page: Page, surface: Locator, name: string): Promise<void> {
  for (const theme of ["light", "dark"] as const) {
    await page.getByLabel("Theme").selectOption(theme);
    await expect(surface).toBeVisible();
    await surface.screenshot({
      path: `${shots}/${name.replace("THEME", theme)}.png`,
      animations: "disabled",
    });
  }
}

type Json = Record<string, unknown>;
const t = (text: string): Json => ({ type: "text", text });
const p = (text: string): Json => ({ type: "paragraph", content: [t(text)] });
const n = (type: string, attrs: Json, ...content: Json[]): Json => ({ type, attrs, content });
const li = (text: string): Json => n("listItem", {}, p(text));
const cell = (type: "tableCell" | "tableHeader", text: string): Json => n(type, {}, p(text));

const WORDS = {
  ar: ["عنصر أول", "عنصر ثان", "عمود أول", "عمود ثان", "نص التنبيه", "ملخص", "داخل", "اقتباس"],
  en: [
    "first item",
    "second item",
    "col one",
    "col two",
    "callout text",
    "summary",
    "inside",
    "quote",
  ],
} as const;

/** One of every block, in the words of a language. */
function blocks(lang: "ar" | "en"): Json[] {
  const w = WORDS[lang];
  return [
    n("bulletList", {}, li(w[0]), li(w[1])),
    n("orderedList", {}, li(w[0]), li(w[1])),
    n(
      "table",
      {},
      n(
        "tableRow",
        {},
        cell("tableHeader", lang === "ar" ? "أ" : "A"),
        cell("tableHeader", lang === "ar" ? "ب" : "B"),
      ),
      n("tableRow", {}, cell("tableCell", "1"), cell("tableCell", "2")),
    ),
    n("columns", {}, n("column", {}, p(w[2])), n("column", {}, p(w[3]))),
    n("callout", { variant: "info" }, p(w[4])),
    n("toggle", {}, n("toggleSummary", {}, t(w[5])), n("toggleContent", {}, p(w[6]))),
    n("blockquote", {}, p(w[7])),
  ];
}

async function open(page: Page, content: Json[], dir: "ltr" | "rtl" = "ltr"): Promise<Locator> {
  await page.setViewportSize({ width: 1000, height: 1000 });
  await page.goto("/");
  const surface = docSurface(page);
  await expect(surface).toBeVisible();
  await page.evaluate(
    ([doc, d]) =>
      window.__muharrir?.["doc"]?.setContent({
        type: "doc",
        attrs: { dir: d },
        content: doc,
      } as never),
    [content, dir] as const,
  );
  await expect(surface.locator(":scope > *")).toHaveCount(content.length);
  await page.evaluate(() => document.fonts.ready);
  return surface;
}

/** The left and right edges of the first piece of text in `el` (viewport pixels). */
const textEdges = (el: Locator): Promise<{ left: number; right: number }> =>
  el.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getClientRects()[0];
    if (!r) throw new Error("no text");
    return { left: r.left, right: r.right };
  });

/** Does the list draw its markers in the gutter on the right or on the left (the side of its own start)? */
async function markerSide(page: Page, list: Locator): Promise<"left" | "right" | "none"> {
  const { padLeft, padRight } = await list.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      padLeft: Number.parseFloat(cs.paddingLeft),
      padRight: Number.parseFloat(cs.paddingRight),
    };
  });
  const width = (await rect(list)).right - (await rect(list)).left;
  const pixels = await ink(page, list);
  const inLeft = pixels.filter(([x]) => x < padLeft).length;
  const inRight = pixels.filter(([x]) => x >= width - padRight).length;
  if (inLeft === 0 && inRight === 0) return "none";
  return inLeft > inRight ? "left" : "right";
}

for (const [dir, lang] of [
  ["rtl", "ar"],
  ["ltr", "en"],
] as const) {
  const rtl = dir === "rtl";
  test(`EC-BID-05 a ${dir} page: list markers, table and column order, callout icon, chevron and quote bar mirror`, async ({
    page,
  }) => {
    const surface = await open(page, blocks(lang), dir);
    // Lists: the gutter and its markers are at the start of the page.
    const bullets = surface.locator("ul").first();
    const numbers = surface.locator("ol").first();
    expect(await markerSide(page, bullets)).toBe(rtl ? "right" : "left");
    expect(await markerSide(page, numbers)).toBe(rtl ? "right" : "left");
    // Table: the first column is at the start.
    const cells = surface.locator("table tr").first().locator("th");
    const [a, b] = [await rect(cells.nth(0)), await rect(cells.nth(1))];
    expect(a.left < b.left).toBe(!rtl);
    // Columns: the first column is at the start.
    const cols = surface.locator(".muharrir-columns > *, [data-type='columns'] > *");
    const [c1, c2] = [await rect(cols.nth(0)), await rect(cols.nth(1))];
    expect(c1.left < c2.left).toBe(!rtl);
    // Callout: the icon sits at the start, the text after it.
    const callout = surface.locator(".muharrir-callout").first();
    const icon = await rect(callout.locator(".muharrir-callout__icon, svg").first());
    const text = await textEdges(callout.locator("p").first());
    expect(icon.left < text.left).toBe(!rtl);
    // Toggle: the chevron points to where reading goes, and down when open.
    const toggle = surface.locator(".muharrir-toggle").first();
    expect(await tipOf(page, toggle.locator(".muharrir-toggle__chevron"))).toBe(
      rtl ? "left" : "right",
    );
    await toggle.locator(".muharrir-toggle__chevron").click();
    await expect(toggle).toHaveAttribute("data-open", "");
    await page.mouse.move(0, 0);
    expect(await tipOf(page, toggle.locator(".muharrir-toggle__chevron"))).toBe("down");
    // Quote: the bar is on the start side.
    const sides = await surface.locator("blockquote").evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        left: Number.parseFloat(cs.borderLeftWidth),
        right: Number.parseFloat(cs.borderRightWidth),
      };
    });
    expect(rtl ? sides.right > 0 && sides.left === 0 : sides.left > 0 && sides.right === 0).toBe(
      true,
    );
    await shoot(page, surface, `blocks-${lang}-THEME-1000-${dir}-page`);
  });
}

test("EC-BID-05 a block's own dir is honored inside a page that reads the other way", async ({
  page,
}) => {
  const w = WORDS;
  const surface = await open(page, [
    // An English callout holding an Arabic list, and the reverse, on a page of either direction.
    n(
      "callout",
      { variant: "info", dir: "ltr" },
      p(w.en[4]),
      n("bulletList", { dir: "rtl" }, li(w.ar[0]), li(w.ar[1])),
    ),
    n(
      "callout",
      { variant: "info", dir: "rtl" },
      p(w.ar[4]),
      n("bulletList", { dir: "ltr" }, li(w.en[0]), li(w.en[1])),
    ),
  ]);
  const callouts = surface.locator(".muharrir-callout");
  const [english, arabic] = [callouts.nth(0), callouts.nth(1)];
  // Each callout reads its own way: its icon is at its own start.
  const iconOf = async (c: Locator): Promise<number> =>
    (await rect(c.locator(".muharrir-callout__icon, svg").first())).left;
  const [eIcon, eText] = [
    await iconOf(english),
    (await textEdges(english.locator("p").first())).left,
  ];
  const [aIcon, aText] = [
    await iconOf(arabic),
    (await textEdges(arabic.locator("p").first())).left,
  ];
  expect(eIcon < eText).toBe(true);
  expect(aIcon < aText).toBe(false);
  // The list inside keeps its own markers: Arabic ones on the right, English ones on the left.
  expect(await markerSide(page, english.locator("ul"))).toBe("right");
  expect(await markerSide(page, arabic.locator("ul"))).toBe("left");
  await shoot(page, surface, "blocks-mixed-THEME-1000-callouts");
});

/**
 * EC-BID-07: a mention, a date and an emoji in mixed text are isolated. Each one reads its own way inside, and the
 * words around it keep their order: the chip is one block in the line, never pulled apart by the text next to it.
 */

const mention = (label: string): Json => ({
  type: "mention",
  attrs: { kind: "user", targetId: "u1", label, href: null },
});
const date = (value: string): Json => ({ type: "date", attrs: { value } });
const emoji: Json = { type: "emoji", attrs: { name: "tada", char: "🎉", src: null } };
const para = (...content: Json[]): Json => ({ type: "paragraph", content });

/** One piece of a line: a run of text or a chip, with where it sits and, for a chip, where its letters sit. */
interface Piece {
  readonly kind: "text" | "chip";
  readonly text: string;
  readonly center: number;
  readonly letters: readonly { readonly ch: string; readonly x: number }[];
}

async function pieces(paragraph: Locator): Promise<Piece[]> {
  return paragraph.evaluate((p) => {
    const out: Piece[] = [];
    const lettersOf = (node: Text): { ch: string; x: number }[] => {
      const r = document.createRange();
      const list: { ch: string; x: number }[] = [];
      for (let i = 0; i < node.length; i++) {
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const box = r.getBoundingClientRect();
        list.push({ ch: node.data.charAt(i), x: (box.left + box.right) / 2 });
      }
      return list;
    };
    for (const node of p.childNodes) {
      if (node instanceof Text && node.data.trim() !== "") {
        const letters = lettersOf(node).filter((l) => l.ch.trim() !== "");
        const xs = letters.map((l) => l.x);
        out.push({
          kind: "text",
          text: node.data.trim(),
          center: (Math.min(...xs) + Math.max(...xs)) / 2,
          letters,
        });
      } else if (node instanceof HTMLElement && node.classList.contains("muharrir-mention")) {
        const box = node.getBoundingClientRect();
        const inner = node.firstChild instanceof Text ? lettersOf(node.firstChild) : [];
        out.push({
          kind: "chip",
          text: node.textContent ?? "",
          center: (box.left + box.right) / 2,
          letters: inner.filter((l) => l.ch.trim() !== ""),
        });
      } else if (node instanceof HTMLElement) {
        const box = node.getBoundingClientRect();
        out.push({
          kind: "chip",
          text: node.textContent ?? "",
          center: (box.left + box.right) / 2,
          letters:
            node.firstChild instanceof Text
              ? lettersOf(node.firstChild).filter((l) => l.ch.trim() !== "")
              : [],
        });
      }
    }
    return out;
  });
}

const RTL_LETTER = /[֐-ࣿ]/;
const FIRST_STRONG = /[\p{L}]/u;

/** A chip reads in the direction of its first letter: its letters run that way, `@` or a digit sign included. */
function readsItsOwnWay(piece: Piece): boolean {
  const letters = piece.letters;
  const firstLetter = piece.text.match(FIRST_STRONG)?.[0] ?? "";
  const rtl = RTL_LETTER.test(firstLetter);
  const xs = letters.map((l) => l.x);
  // Logical order must be monotone on the screen: left to right, or right to left.
  const ordered = xs.every(
    (x, i) => i === 0 || (rtl ? x < (xs[i - 1] ?? 0) : x > (xs[i - 1] ?? 0)),
  );
  return ordered;
}

const LINES: readonly { name: string; line: Json[]; dir: "rtl" | "ltr" }[] = [
  {
    name: "Arabic line, a Latin name and a date",
    dir: "rtl",
    line: [
      t("كلم "),
      mention("Sara Ali"),
      t(" غدا "),
      date("2026-12-10"),
      t(" ثم "),
      emoji,
      t(" انتهى"),
    ],
  },
  {
    name: "Latin line, an Arabic name and a date",
    dir: "ltr",
    line: [
      t("Ask "),
      mention("سارة علي"),
      t(" tomorrow "),
      date("2026-12-10"),
      t(" then "),
      emoji,
      t(" done"),
    ],
  },
  {
    name: "Arabic line, an Arabic name",
    dir: "rtl",
    line: [t("كلم "), mention("سارة علي"), t(" غدا")],
  },
  {
    name: "Latin line, a Latin name and a number",
    dir: "ltr",
    line: [t("Ask "), mention("Sara Ali"), t(" 3 tasks")],
  },
];

for (const [index, { name, line, dir }] of LINES.entries()) {
  test(`EC-BID-07 ${name}: each chip reads its own way and its neighbors keep their order`, async ({
    page,
  }) => {
    const surface = await open(page, [para(...line)]);
    const row = surface.locator("p").first();
    const list = await pieces(row);
    expect(list.length).toBeGreaterThan(2);
    // The pieces follow one another across the line the way the line reads.
    const centers = list.map((piece) => piece.center);
    for (let i = 1; i < centers.length; i++)
      expect(
        dir === "rtl"
          ? (centers[i] ?? 0) < (centers[i - 1] ?? 0)
          : (centers[i] ?? 0) > (centers[i - 1] ?? 0),
        `${list[i - 1]?.text} then ${list[i]?.text}`,
      ).toBe(true);
    // Inside a mention the letters run the way its own first letter says.
    for (const piece of list.filter((x) => x.kind === "chip" && x.text.trim().length > 2))
      expect(readsItsOwnWay(piece), `${piece.text} reads in its own direction`).toBe(true);
    await shoot(page, surface, `chips-${dir === "rtl" ? "ar" : "en"}-THEME-1000-${index + 1}`);
  });
}
