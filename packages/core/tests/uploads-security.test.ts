import { describe, expect, it } from "vitest";
import { displayName, storageKey } from "../src/uploads/filename.ts";
import { isActiveSvg, safeMime } from "../src/uploads/sniff.ts";
import type { UploadKind } from "../src/uploads/types.ts";
import { validateFile } from "../src/uploads/validate.ts";

const text = (s: string, name: string, type: string): File => new File([s], name, { type });
const bytes = (b: number[], name: string, type: string): File =>
  new File([new Uint8Array(b)], name, { type });
const ALL = new Set<UploadKind>(["image", "video", "audio", "file"]);
const limit = () => ({ maxBytes: 10 * 1024 * 1024, accept: ["*"] });
const check = (f: File) => validateFile(f, ALL, limit);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];

describe("EC-SEC-09 · upload content is judged by its bytes, never by what it claims", () => {
  it("MIME spoofing: HTML, script and executables declared as images are refused", async () => {
    for (const [body, name] of [
      ["<html><script>alert(1)</script></html>", "x.png"],
      ["<script>alert(1)</script>", "x.gif"],
      ["#!/bin/sh\nrm -rf /", "x.jpg"],
    ] as const)
      expect(await check(text(body, name, "image/png")), name).toMatchObject({
        ok: false,
        reason: "type-mismatch",
      });
    expect(await check(bytes([0x4d, 0x5a, 0x90, 0, 3, 0], "photo.png", "image/png"))).toMatchObject(
      {
        ok: false,
        reason: "type-not-allowed",
      },
    );
  });

  it("polyglots: real image bytes win over a lying extension or type, and are served as that image", async () => {
    const polyglot = bytes(
      [...PNG, ...new TextEncoder().encode("<script>alert(1)</script>")],
      "a.html",
      "text/html",
    );
    expect(await check(polyglot)).toMatchObject({ ok: true, kind: "image", mime: "image/png" });
  });

  it("SVG with anything executable is refused; a clean SVG is an image (shown through <img> only)", async () => {
    const bad = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><text>x</text></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe src="https://evil.example"></iframe></foreignObject></svg>',
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "boom">]><svg xmlns="http://www.w3.org/2000/svg"/>',
      // Hidden after the 512 bytes the type sniffer looks at:
      `<svg xmlns="http://www.w3.org/2000/svg">${"<!-- pad -->".repeat(80)}<script>alert(1)</script></svg>`,
    ];
    for (const svg of bad)
      expect(await check(text(svg, "x.svg", "image/svg+xml")), svg.slice(0, 60)).toMatchObject({
        ok: false,
        reason: "type-not-allowed",
      });
    const clean =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';
    expect(await check(text(clean, "ok.svg", "image/svg+xml"))).toMatchObject({
      ok: true,
      kind: "image",
      mime: "image/svg+xml",
    });
    expect(isActiveSvg(clean)).toBe(false);
  });

  it("an attachment declared as a page or script is stored as a download (octet-stream), not as that type", async () => {
    for (const type of [
      "text/html",
      "application/xhtml+xml",
      "text/javascript",
      "application/javascript",
      "application/xml",
      "TEXT/HTML; charset=utf-8",
    ]) {
      const r = await check(text("hello", "page.dat", type));
      expect(r, type).toMatchObject({ ok: true, kind: "file", mime: "application/octet-stream" });
    }
    expect(safeMime("text/plain")).toBe("text/plain");
    expect(await check(text("a,b", "t.csv", "text/csv"))).toMatchObject({
      ok: true,
      mime: "text/csv",
    });
  });

  it("path traversal and separators never reach the storage key, whatever the display name", () => {
    for (const name of [
      "../../etc/passwd",
      "..\\..\\windows\\system32\\cmd.exe",
      "/abs/path.png",
      "a/../../b.png",
      "x\u0000.png",
      "%2e%2e%2fsecret.png",
    ]) {
      const key = storageKey(name, "image/png", "ab12cd");
      expect(key, name).toMatch(/^[A-Za-z0-9._-]+$/);
      expect(key, name).not.toMatch(/\.\.|[\\/]/);
    }
  });

  it("control and bidi-override characters cannot spoof an extension in the display name; ordinary text is untouched", () => {
    const spoof = displayName("invoice‮fdp.exe", "application/pdf", "file", new Date());
    expect(spoof).toBe("invoicefdp.exe");
    expect(spoof).not.toMatch(/[‪-‮⁦-⁩]/);
    expect(displayName("a\u0000b\u001fc\u007fd.pdf", "application/pdf", "file", new Date())).toBe(
      "abcd.pdf",
    );
    // Arabic, emoji and an LRM/RLM mark that people do type are kept exactly.
    expect(displayName("تقرير‏ 🎉.pdf", "application/pdf", "file", new Date())).toBe("تقرير‏ 🎉.pdf");
  });
});
