import { build, createEditor, type JSONObject, MuharrirError, writeZip } from "@muharrir/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { csvToTable, fromDocx, fromXlsx, readZipAsync, tableToXlsx, toDocx } from "../src/index.ts";
import { deflateZip, utf8 } from "./helpers.ts";

/** Byte offset of the compressed data of the first entry. */
const dataStart = (zip: Uint8Array): number => {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  return 30 + view.getUint16(26, true) + view.getUint16(28, true);
};
/** A compressed archive whose first entry starts with a block type that does not exist (binary 11). */
const damaged = async (path: string, xml: string): Promise<Uint8Array> => {
  const zip = await deflateZip([{ path, data: utf8(xml) }]);
  zip[dataStart(zip)] = 0b111;
  return zip;
};
const failure = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => error,
  );

describe("EC-IMP-04 · damaged ZIP entries", () => {
  it("an entry that is not valid deflate data fails with E_SCHEMA and names the entry", async () => {
    const error = await failure(readZipAsync(await damaged("a/b.xml", "<x/>".repeat(50))));
    expect(error).toBeInstanceOf(MuharrirError);
    expect(error).toMatchObject({ code: "E_SCHEMA" });
    expect(String(error)).toContain("a/b.xml");
  });

  it("an entry whose compressed data stops early fails the same way", async () => {
    const zip = await deflateZip([{ path: "a.xml", data: utf8("<x>text</x>".repeat(90)) }]);
    const view = new DataView(zip.buffer);
    const central = view.getUint32(zip.length - 6, true);
    view.setUint32(central + 20, view.getUint32(central + 20, true) - 6, true);
    expect(await failure(readZipAsync(zip))).toMatchObject({ code: "E_SCHEMA" });
  });

  it("the DOCX and the XLSX importer both pass that error on", async () => {
    const docx = await failure(fromDocx(await damaged("word/document.xml", "<w:document/>")));
    const xlsx = await failure(fromXlsx(await damaged("xl/workbook.xml", "<workbook/>")));
    for (const error of [docx, xlsx]) {
      expect(error).toBeInstanceOf(MuharrirError);
      expect(error).toMatchObject({ code: "E_SCHEMA" });
    }
  });
});

const RUNS = Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 100);
const { doc, p, h, ul, text } = build;
const accept =
  (editor: ReturnType<typeof createEditor>) =>
  ({ json }: { readonly json: JSONObject }): void => {
    expect(editor.setContent(json).ok).toBe(true);
  };

describe("EC-IMP-02 / EC-IMP-04 · damage inside a package that is otherwise intact", () => {
  // Each part is damaged before it is packed, so sizes and checksums are right and the damage reaches the XML code.
  const edits = fc.array(
    fc.record({
      part: fc.nat(30),
      at: fc.nat(6000),
      drop: fc.nat(40),
      put: fc.oneof(
        fc.string({ maxLength: 6 }),
        fc.constantFrom(
          "<",
          ">",
          "</w:p>",
          "<w:p>",
          '"',
          "&#0;",
          "&#xFFFFFFFF;",
          "&x;",
          "-1",
          "1e99",
        ),
      ),
    }),
    { minLength: 1, maxLength: 4 },
  );
  const damage = async (
    good: Uint8Array,
    list: readonly { part: number; at: number; drop: number; put: string }[],
  ): Promise<Uint8Array> => {
    const parts = (await readZipAsync(good)).map((e) => ({
      path: e.path,
      xml: new TextDecoder().decode(e.data),
    }));
    for (const e of list) {
      const part = parts[e.part % parts.length];
      if (!part) continue;
      const at = e.at % (part.xml.length + 1);
      part.xml = part.xml.slice(0, at) + e.put + part.xml.slice(at + e.drop);
    }
    return writeZip(parts.map((x) => ({ path: x.path, data: utf8(x.xml) })));
  };

  it("DOCX: imports to a document the editor accepts, or fails with a MuharrirError", async () => {
    const good = toDocx(
      doc(h(1, text("Title")), p(text("نص and text")), ul([p(text("one"))], [p(text("two"))])),
    ).bytes;
    const editor = createEditor({ preset: "blocks" });
    await fc.assert(
      fc.asyncProperty(edits, async (list) => {
        const error = await failure(fromDocx(await damage(good, list)).then(accept(editor)));
        if (error !== undefined) expect(error).toBeInstanceOf(MuharrirError);
      }),
      { numRuns: RUNS },
    );
    editor.destroy();
  });

  it("XLSX: imports to a document the editor accepts, or fails with a MuharrirError", async () => {
    const good = tableToXlsx(csvToTable("Name,Qty\nApple,3\nتفاح,12"));
    const editor = createEditor({ preset: "blocks" });
    await fc.assert(
      fc.asyncProperty(edits, async (list) => {
        const error = await failure(fromXlsx(await damage(good, list)).then(accept(editor)));
        if (error !== undefined) expect(error).toBeInstanceOf(MuharrirError);
      }),
      { numRuns: RUNS },
    );
    editor.destroy();
  });
});
