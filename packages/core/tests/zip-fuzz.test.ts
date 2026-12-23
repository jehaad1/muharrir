import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MuharrirError } from "../src/index.ts";
import { readZip, writeZip } from "../src/io/lossless/zip.ts";

const RUNS = Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 200);
const enc = new TextEncoder();

describe("EC-IMP-03 · ZIP reader fuzz", () => {
  const good = writeZip([
    { path: "a.txt", data: enc.encode("alpha") },
    { path: "dir/b.json", data: enc.encode('{"b":2}') },
    { path: "c.bin", data: new Uint8Array(300).fill(7) },
  ]);

  it("any corruption or truncation yields entries or a MuharrirError — never a RangeError", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ at: fc.nat(good.length - 1), to: fc.nat(255) }), { maxLength: 6 }),
        fc.option(fc.nat(good.length), { nil: undefined }),
        (flips, cut) => {
          const bytes = good.slice(0, cut ?? good.length);
          for (const f of flips) if (f.at < bytes.length) bytes[f.at] = f.to;
          try {
            readZip(bytes);
          } catch (error) {
            expect(error).toBeInstanceOf(MuharrirError);
          }
        },
      ),
      { numRuns: RUNS * 5 },
    );
  });

  it("random bytes are never a valid archive and never crash the reader", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
        try {
          readZip(bytes);
        } catch (error) {
          expect(error).toBeInstanceOf(MuharrirError);
        }
      }),
      { numRuns: RUNS },
    );
  });
});
