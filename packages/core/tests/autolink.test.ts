import { describe, expect, it } from "vitest";
import { findLinks } from "../src/features/link/autolink.ts";

const found = (text: string): string[] => findLinks(text).map((l) => text.slice(l.start, l.end));
const hrefs = (text: string): string[] => findLinks(text).map((l) => l.href);

describe("EC-LNK-01 · autolink matrix", () => {
  const cases: [string, string[]][] = [
    ["visit https://example.com now", ["https://example.com"]],
    ["see https://example.com.", ["https://example.com"]],
    ["see https://example.com, then", ["https://example.com"]],
    ["(https://example.com)", ["https://example.com"]],
    ["(see https://example.com/a)", ["https://example.com/a"]],
    ["https://en.wikipedia.org/wiki/Foo_(bar)", ["https://en.wikipedia.org/wiki/Foo_(bar)"]],
    ["(https://en.wikipedia.org/wiki/Foo_(bar))", ["https://en.wikipedia.org/wiki/Foo_(bar)"]],
    ["[https://example.com/a]", ["https://example.com/a"]],
    ["<https://example.com/a>", ["https://example.com/a"]],
    ["“https://example.com/a”", ["https://example.com/a"]],
    ["wow https://example.com/a!?", ["https://example.com/a"]],
    ["go: https://example.com/a?x=1&y=2#top;", ["https://example.com/a?x=1&y=2#top"]],
    ["www.example.com is up", ["www.example.com"]],
    ["www.example.co.uk/path?q=1.", ["www.example.co.uk/path?q=1"]],
    ["mail me@example.com today", ["me@example.com"]],
    ["mail first.last+tag@sub.example.org.", ["first.last+tag@sub.example.org"]],
    ["http://localhost:3000/app", ["http://localhost:3000/app"]],
    ["localhost:8080/health", ["localhost:8080/health"]],
    ["http://127.0.0.1:5173 and 192.168.0.1:80", ["http://127.0.0.1:5173", "192.168.0.1:80"]],
    ["http://[::1]:8080/x", ["http://[::1]:8080/x"]],
    ["https://مثال.إختبار/صفحة", ["https://مثال.إختبار/صفحة"]],
    ["انظر https://مثال.إختبار،", ["https://مثال.إختبار"]],
    ["يرجى زيارة www.مثال.com؟", ["www.مثال.com"]],
    ["https://例え.jp/パス。", ["https://例え.jp/パス。"]],
    ["https://bücher.example/straße", ["https://bücher.example/straße"]],
    ["https://user@host.example/", ["https://user@host.example/"]],
    ["https://a.b/c d", ["https://a.b/c"]],
    ["ftp://files.example.com/a.txt", ["ftp://files.example.com/a.txt"]],
  ];
  for (const [text, expected] of cases) {
    it(`finds ${JSON.stringify(expected)} in ${JSON.stringify(text)}`, () => {
      expect(found(text)).toEqual(expected);
    });
  }

  it("does not link prose that merely contains dots, versions or file names", () => {
    for (const text of [
      "file.txt and v1.2.3",
      "e.g. i.e. etc.",
      "3.14159",
      "a@b",
      "see section 2.1.",
      "nasa.gov",
      "Mr. Smith",
    ]) {
      expect(found(text), text).toEqual([]);
    }
  });

  it("stores a usable href: www gets https, addresses get mailto, bare localhost gets http", () => {
    expect(hrefs("www.example.com")).toEqual(["https://www.example.com"]);
    expect(hrefs("me@example.com")).toEqual(["mailto:me@example.com"]);
    expect(hrefs("localhost:3000")).toEqual(["http://localhost:3000"]);
    expect(hrefs("https://example.com")).toEqual(["https://example.com"]);
  });

  it("is linear on pathological input (no catastrophic backtracking)", () => {
    const t0 = performance.now();
    findLinks(`https://${"a.".repeat(5000)}`);
    findLinks(`${"www.".repeat(3000)}`);
    findLinks(`${"a@".repeat(5000)}`);
    findLinks(`https://example.com/${"(".repeat(20000)}`);
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  it("reports offsets that slice back to the link even with emoji and RTL before it", () => {
    const text = "👨‍👩‍👧 مرحبا https://example.com/ا";
    const [link] = findLinks(text);
    expect(link && text.slice(link.start, link.end)).toBe("https://example.com/ا");
  });
});
