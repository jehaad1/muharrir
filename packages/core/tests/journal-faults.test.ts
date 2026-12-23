import fc from "fast-check";
import { expect, it } from "vitest";
import { createJournal, type JSONObject, memoryKeyValue } from "../src/index.ts";
import { isRecord } from "../src/internal/json.ts";

const documentAt = (version: number): JSONObject => ({
  type: "doc",
  attrs: { schemaVersion: 1 },
  content: Array.from({ length: 8 }, (_, i) => ({
    type: "paragraph",
    attrs: { id: `block-${i}` },
    content: [{ type: "text", text: i === 0 ? `version-${version}` : "unchanged" }],
  })),
});

it("EC-LSS-23 journal fault injection: truncate, corrupt, duplicate, omit or reorder records never restores a hybrid", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("truncate", "corrupt", "duplicate", "omit", "reorder"),
      fc.integer({ min: 0, max: 4 }),
      fc.array(fc.nat(100), { minLength: 5, maxLength: 5 }),
      async (fault, victim, ranks) => {
        const store = memoryKeyValue();
        const options = {
          store,
          docId: "faults",
          clock: { now: () => 1000 },
          delta: { minBlocks: 2, maxDeltas: 16, compactRatio: 20 },
        };
        const journal = createJournal(options);
        const states = Array.from({ length: 6 }, (_, i) => documentAt(i));
        for (const state of states) expect((await journal.write(state)).ok).toBe(true);
        const keys = Array.from({ length: 5 }, (_, i) => `journalx:faults:d:${i}`);
        const frames = await Promise.all(keys.map((key) => store.get<JSONObject>(key)));
        expect(frames.every((frame) => frame !== null)).toBe(true);
        // Physical delivery order and slot placement must not change replay order (the seq is authoritative).
        const order = ranks.map((rank, i) => ({ rank, i })).sort((a, b) => a.rank - b.rank);
        for (const [slot, entry] of order.entries()) {
          const key = keys[slot];
          const frame = frames[entry.i];
          if (!key || !frame) throw new Error("missing fixture frame");
          await store.set(key, frame);
        }
        const slot = order.findIndex((entry) => entry.i === victim);
        const key = keys[slot];
        const frame = frames[victim];
        if (!key || !isRecord(frame) || typeof frame["body"] !== "string")
          throw new Error("invalid fixture frame");
        if (fault === "omit") await store.delete(key);
        else if (fault === "duplicate") {
          const previous = frames[victim === 0 ? 1 : victim - 1];
          if (!previous) throw new Error("missing duplicate fixture");
          await store.set(key, previous);
        } else if (fault === "truncate")
          await store.set(key, { ...frame, body: frame["body"].slice(0, -1) });
        else if (fault === "corrupt")
          // Same length, still valid JSON: only the checksum detects this change.
          await store.set(key, { ...frame, body: frame["body"].replace("version-", "changed-") });
        const restored = createJournal(options);
        expect((await restored.latest())?.json).toEqual(states[fault === "reorder" ? 5 : victim]);
        if (fault === "truncate" || fault === "corrupt") expect(restored.report().corrupt).toBe(1);
      },
    ),
    { numRuns: Number(process.env["MUHARRIR_FUZZ_RUNS"] ?? 100) },
  );
});
