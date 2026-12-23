import { describe, expect, it } from "vitest";
import {
  build,
  createEditor,
  createRedactor,
  type JSONObject,
  type MuharrirEditor,
  PII_RULES,
  type PolicyAuditEvent,
  redactDoc,
} from "../src/index.ts";

const T = build.text;
const bold = (text: string): JSONObject => ({ type: "text", text, marks: [{ type: "bold" }] });
const linked = (text: string, href: string): JSONObject => ({
  type: "text",
  text,
  marks: [{ type: "link", attrs: { href } }],
});
const doc = build.doc(
  build.p(T("Write to "), linked("Ada", "mailto:ada@example.com"), T(" soon.")),
  build.p(T("or gr"), bold("ace@exa"), T("mple.com today")),
  build.p(T("Nothing private here.")),
);
const mk = (purposes: readonly ("ai" | "export")[], events: PolicyAuditEvent[] = []) =>
  createEditor({
    preset: "blocks",
    content: doc,
    policy: { ...createRedactor(PII_RULES, purposes), audit: (e) => void events.push(e) },
  });
const outputs = (e: MuharrirEditor): string[] => [
  e.getHTML(),
  e.getText(),
  e.getMarkdown().output,
  e.getMarkdown({ sidecar: true }).output,
];
/** The text of a Markdown sidecar, decoded. */
const decoded = (md: string): string =>
  atob(
    (/len=\d+\n([\w\n-]+)\n-->/.exec(md)?.[1] ?? "")
      .replaceAll("\n", "")
      .replaceAll("-", "+")
      .replaceAll("_", "/"),
  );

describe("a policy's `redact` on exports (the export half of LSS-26)", () => {
  it("no export carries what the policy masks: not in text, across formatting, in a link, or in the sidecar", () => {
    const e = mk(["export"]);
    for (const out of outputs(e)) {
      expect(out + decoded(out)).not.toMatch(/ada@|ace@|mple\.com/);
      expect(out).toContain("Nothing private here.");
    }
    expect(e.getText()).toContain("or [redacted:email] today");
    e.destroy();
  });

  it("the Markdown report and the audit record count the places, without their content", () => {
    const events: PolicyAuditEvent[] = [];
    const e = mk(["export"], events);
    const { report } = e.getMarkdown();
    expect(report.losses).toContainEqual({
      kind: "node",
      type: "text",
      attrs: ["redacted"],
      count: 2,
    });
    expect(events.at(-1)).toMatchObject({ action: "export", detail: "markdown", redacted: 2 });
    expect(JSON.stringify(events)).not.toContain("example");
    e.destroy();
  });

  it("the document and its JSON stay as they are, and a policy for another purpose changes no export", () => {
    const e = mk(["export"]);
    outputs(e);
    expect(JSON.stringify(e.getJSON())).toContain("ada@example.com");
    e.destroy();
    const ai = mk(["ai"]);
    expect(ai.getHTML()).toContain("mailto:ada@example.com");
    expect(ai.getMarkdown().report.losses.some((l) => l.attrs.includes("redacted"))).toBe(false);
    ai.destroy();
  });

  it("`redactDoc` keeps ids and addresses of media", () => {
    const id = "123456789012";
    const src = "https://cdn.test/123456789012.png";
    const { json, count } = redactDoc(
      { type: "doc", content: [{ type: "image", attrs: { id, src, alt: "call 0123456789012" } }] },
      (t) => t.replace(/\d{9,}/g, "#"),
    );
    expect(json).toEqual({
      type: "doc",
      content: [{ type: "image", attrs: { id, src, alt: "call #" } }],
    });
    expect(count).toBe(1);
  });
});
