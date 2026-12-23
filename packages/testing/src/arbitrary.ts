import type { JSONObject } from "@muharrir/core";
import fc from "fast-check";

/** What the generated documents may contain. */
export interface ArbitraryDocOptions {
  /** Attach unique valid block ids (so ids participate in round-trip comparisons). */
  readonly ids?: boolean;
  /** `markdown` restricts to what portable Markdown can express (no attrs, no underline/sub/sup/highlight). */
  readonly capabilities?: "full" | "markdown";
  readonly maxBlocks?: number;
  readonly maxDepth?: number;
}

const ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** Words covering Latin, accents, Arabic (with tashkeel), Hebrew, CJK, emoji (ZWJ/flags), digits. */
const WORDS: readonly string[] = [
  "alpha",
  "Beta",
  "café",
  "naïve",
  "Straße",
  "ΣΊΣΥΦΟΣ",
  "مرحبا",
  "مُحَمَّد",
  "العالم",
  "שלום",
  "中文",
  "日本語",
  "👨‍👩‍👧",
  "🇸🇦",
  "👍🏽",
  "42",
  "x",
  "a1",
  "ﬁne",
  "é",
];

const word = fc.constantFrom(...WORDS);
/** Text of 1–4 words separated by single spaces (never leading/trailing space, never markdown-special chars). */
const phrase = fc.array(word, { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));

function marksFor(capabilities: "full" | "markdown"): fc.Arbitrary<JSONObject[]> {
  const common: JSONObject[] = [{ type: "bold" }, { type: "italic" }, { type: "strike" }];
  const full: JSONObject[] = [
    ...common,
    { type: "underline" },
    { type: "highlight", attrs: { color: "yellow" } },
  ];
  const pool = capabilities === "markdown" ? common : full;
  const links: JSONObject = {
    type: "link",
    attrs: { href: "https://example.com/a?b=1", title: null },
  };
  return fc
    .subarray([...pool, links], { minLength: 0, maxLength: 2 })
    .map((m) => m.map((x) => ({ ...x })));
}

function inline(capabilities: "full" | "markdown"): fc.Arbitrary<JSONObject[]> {
  const run = fc
    .tuple(phrase, marksFor(capabilities), fc.boolean())
    .map(([text, marks, code]): JSONObject => {
      if (code) return { type: "text", text, marks: [{ type: "code" }] };
      return marks.length > 0 ? { type: "text", text, marks } : { type: "text", text };
    });
  return fc.array(run, { minLength: 1, maxLength: 4 }).map((runs) => {
    // Separate adjacent runs with plain text so serializers cannot merge or re-order marks across run boundaries.
    const out: JSONObject[] = [];
    runs.forEach((r, i) => {
      if (i > 0) out.push({ type: "text", text: " " });
      out.push(r);
    });
    return out;
  });
}

const COLORS = ["red", "blue-bg", "green"] as const;

function blockAttrs(capabilities: "full" | "markdown"): fc.Arbitrary<JSONObject | undefined> {
  if (capabilities === "markdown") return fc.constant(undefined);
  return fc.option(
    fc.record(
      {
        dir: fc.constantFrom("ltr", "rtl"),
        textAlign: fc.constantFrom("center", "end", "justify"),
        textColor: fc.constantFrom(...COLORS),
        indent: fc.integer({ min: 1, max: 4 }),
      },
      { requiredKeys: [] },
    ),
    { nil: undefined },
  ) as fc.Arbitrary<JSONObject | undefined>;
}

/** Document generator for property tests (round-trip, search oracle, sync fuzz). */
export function arbitraryDoc(options: ArbitraryDocOptions = {}): fc.Arbitrary<JSONObject> {
  const caps = options.capabilities ?? "full";
  const maxBlocks = options.maxBlocks ?? 6;
  let counter = 0;
  const nextId = (): string => {
    let n = ++counter;
    let s = "";
    for (let i = 0; i < 12; i++) {
      s += ID_ALPHABET[n % 62];
      n = Math.floor(n / 62) + i + 1;
    }
    return s.padEnd(12, "0").slice(0, 12);
  };
  const withId = (n: JSONObject): JSONObject =>
    options.ids
      ? { ...n, attrs: { ...((n["attrs"] as JSONObject | undefined) ?? {}), id: nextId() } }
      : n;
  const textBlock = fc
    .tuple(inline(caps), blockAttrs(caps))
    .map(
      ([content, attrs]): JSONObject =>
        withId({ type: "paragraph", ...(attrs ? { attrs } : {}), content }),
    );
  const heading = fc
    .tuple(fc.integer({ min: 1, max: 6 }), inline(caps), blockAttrs(caps))
    .map(
      ([level, content, attrs]): JSONObject =>
        withId({ type: "heading", attrs: { level, ...(attrs ?? {}) }, content }),
    );
  const code = fc
    .tuple(
      fc.constantFrom("js", "ts", null),
      fc.array(fc.constantFrom("let a = 1;", "return x", "", "مرحبا"), {
        minLength: 1,
        maxLength: 3,
      }),
    )
    .map(
      ([language, lines]): JSONObject =>
        withId({
          type: "codeBlock",
          attrs: { language },
          content: lines.join("\n") === "" ? [] : [{ type: "text", text: lines.join("\n") }],
        }),
    );
  const divider = fc.constant(0).map((): JSONObject => withId({ type: "divider" }));
  const leaf = fc.oneof(
    { weight: 5, arbitrary: textBlock },
    { weight: 2, arbitrary: heading },
    { weight: 1, arbitrary: code },
    { weight: 1, arbitrary: divider },
  );
  const item = (kind: "listItem" | "taskItem"): fc.Arbitrary<JSONObject> =>
    fc.tuple(inline(caps), fc.boolean()).map(
      ([content, checked]): JSONObject =>
        withId({
          type: kind,
          ...(kind === "taskItem" && checked ? { attrs: { checked: true } } : {}),
          content: [withId({ type: "paragraph", content })],
        }),
    );
  const list = (type: "bulletList" | "orderedList" | "taskList"): fc.Arbitrary<JSONObject> =>
    fc
      .array(item(type === "taskList" ? "taskItem" : "listItem"), { minLength: 1, maxLength: 3 })
      .map((items) => withId({ type, content: items }));
  const quote = fc
    .array(textBlock, { minLength: 1, maxLength: 2 })
    .map((blocks) => withId({ type: "blockquote", content: blocks }));
  // Containers and atoms (full capability only: not expressible in portable Markdown with attrs).
  const container = (inner: fc.Arbitrary<JSONObject>): fc.Arbitrary<JSONObject> =>
    fc.oneof(
      fc
        .tuple(
          fc.constantFrom("info", "success", "warning", "danger", "note", "tip", "neutral", null),
          fc.array(inner, { minLength: 1, maxLength: 2 }),
        )
        .map(([variant, blocks]) =>
          withId({ type: "callout", attrs: { variant }, content: blocks }),
        ),
      fc
        .tuple(
          inline(caps),
          fc.array(inner, { minLength: 0, maxLength: 2 }),
          fc.option(fc.integer({ min: 1, max: 6 }), { nil: undefined }),
        )
        .map(([summary, body, level]) =>
          withId({
            type: "toggle",
            ...(level ? { attrs: { level } } : {}),
            content: [
              { type: "toggleSummary", content: summary },
              { type: "toggleContent", ...(body.length > 0 ? { content: body } : {}) },
            ],
          }),
        ),
      fc
        .array(fc.array(inner, { minLength: 1, maxLength: 2 }), { minLength: 2, maxLength: 3 })
        .map((cols) =>
          withId({
            type: "columns",
            content: cols.map((blocks) => ({ type: "column", content: blocks })),
          }),
        ),
    );
  const atom = fc.oneof(
    fc.constant(0).map((): JSONObject => withId({ type: "pageBreak" })),
    fc
      .constantFrom("x^2", "\\frac{a}{b}", "\\sum_{i=1}^n i")
      .map((latex): JSONObject => withId({ type: "mathBlock", attrs: { latex } })),
    fc.constant(0).map((): JSONObject => withId({ type: "toc" })),
  );
  const rich =
    caps === "full"
      ? [
          { weight: 1, arbitrary: container(textBlock) },
          { weight: 1, arbitrary: atom },
        ]
      : [];
  const block = fc.oneof(
    ...rich,
    { weight: 6, arbitrary: leaf },
    { weight: 1, arbitrary: list("bulletList") },
    { weight: 1, arbitrary: list("orderedList") },
    { weight: 1, arbitrary: list("taskList") },
    { weight: 1, arbitrary: quote },
  );
  return fc.array(block, { minLength: 1, maxLength: maxBlocks }).map((blocks): JSONObject => {
    if (caps !== "markdown") return { type: "doc", content: blocks };
    // Portable Markdown cannot express two adjacent lists/quotes of the same kind (they merge on re-import).
    // That is a documented L2 limitation; keep generated documents inside the expressible subset.
    const mergeable = ["bulletList", "orderedList", "taskList", "blockquote"];
    const separated: JSONObject[] = [];
    for (const b of blocks) {
      const prev = separated[separated.length - 1];
      if (prev && prev["type"] === b["type"] && mergeable.includes(String(b["type"]))) {
        separated.push(withId({ type: "paragraph", content: [{ type: "text", text: "·" }] }));
      }
      separated.push(b);
    }
    return { type: "doc", content: separated };
  });
}
