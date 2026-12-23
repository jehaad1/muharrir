// @vitest-environment jsdom
import { seededRandom } from "@muharrir/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  build,
  createContentEngine,
  createEditor,
  createMemoryAuthority,
  type MuharrirEditor,
  type OtTransport,
  openOtSync,
} from "../src/index.ts";

const T = build.text;
const engine = createContentEngine({ preset: "blocks" });
const open: MuharrirEditor[] = [];
// Virtual time: latency, retries and the convergence wait never race a busy machine (the full suite runs in parallel),
// and every seed replays the same interleaving.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});
/** The network's own latency (a timer the test's clock advances). */
const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Let `ms` of virtual time pass, running every timer and promise due in it. */
const sleep = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => undefined);

/** A hostile network: latency jitter, dropped requests and a partition window, all seeded. */
function hostile(
  inner: OtTransport,
  rand: () => number,
  state: { partitioned: boolean },
): OtTransport {
  const gate = async <R>(fn: () => Promise<R>): Promise<R> => {
    await delay(Math.floor(rand() * 4));
    if (state.partitioned || rand() < 0.08) throw new Error("network");
    return fn();
  };
  return {
    load: () => inner.load(),
    submit: (v, s, c) => gate(() => inner.submit(v, s, c)),
    pull: (v) => gate(() => inner.pull(v)),
    subscribe: (cb) => inner.subscribe(cb),
  };
}

function randomEdit(e: MuharrirEditor, rand: () => number): void {
  const size = e.tiptap.state.doc.content.size;
  const at = (): number => 1 + Math.floor(rand() * Math.max(1, size - 1));
  const r = rand();
  const c = e.tiptap.commands;
  try {
    if (r < 0.45) {
      e.selection.set(at());
      c.insertContent(["lorem ", "مرحبا ", "x", "ipsum "][Math.floor(rand() * 4)] as string);
    } else if (r < 0.6) {
      const a = at();
      e.selection.set(a, Math.min(size - 1, a + 1 + Math.floor(rand() * 4)));
      c.deleteSelection();
    } else if (r < 0.72) {
      e.selection.set(at());
      c.splitBlock();
    } else if (r < 0.8) {
      e.selection.set(at());
      e.commands.insertBlock("heading", { level: 2 });
    } else if (r < 0.86) {
      e.selection.set(at());
      e.commands.toggleBulletList();
    } else if (r < 0.93) {
      const a = at();
      e.selection.set(a, Math.min(size - 1, a + 3));
      e.commands.toggleBold();
    } else e.commands.undo();
  } catch {
    // an edit that is invalid for the current document is simply skipped, like a user's no-op keystroke
  }
}

describe("EC-SYN convergence fuzz (OT over a hostile network)", () => {
  for (let seed = 1; seed <= Number(process.env["MUHARRIR_FUZZ_SEEDS"] ?? 40); seed++) {
    it(`seed ${seed}: 2–4 clients, random edits, drops, latency and a partition converge`, async () => {
      const rand = seededRandom(seed * 7919);
      const authority = createMemoryAuthority(
        engine.compiled.schema,
        engine.load(build.doc(build.p(T("seed text for the fuzz run")))).json,
      );
      const net = { partitioned: false };
      const n = 2 + Math.floor(rand() * 3);
      const clients: MuharrirEditor[] = [];
      for (let i = 0; i < n; i++) {
        const sync = await openOtSync({
          transport: hostile(authority, rand, net),
          clientId: `f${seed}-${i}`,
          retryMs: { min: 2, max: 10 },
          random: rand, // the retry jitter is seeded too
        });
        const e = createEditor({ preset: "blocks", sync });
        const el = document.createElement("div");
        document.body.append(el);
        e.mount(el);
        open.push(e);
        clients.push(e);
      }
      for (let step = 0; step < 24; step++) {
        net.partitioned = step >= 8 && step < 14;
        randomEdit(clients[Math.floor(rand() * n)] as MuharrirEditor, rand);
        if (rand() < 0.5) await sleep(Math.floor(rand() * 5));
      }
      net.partitioned = false;
      for (let round = 0; round < 500; round++) {
        await sleep(8);
        if (
          clients.every(
            (c) => c.sync?.pending.getSnapshot() === 0 && c.sync?.status.getSnapshot() === "synced",
          )
        )
          break;
      }
      await sleep(30);
      const docs = clients.map((c) => JSON.stringify(c.getJSON({ compact: false })));
      for (const d of docs) expect(d).toBe(docs[0]);
      // The authority's document equals every client's (ids included).
      expect(JSON.stringify(engine.canonical(authority.json()))).toBe(
        JSON.stringify(engine.canonical(clients[0]?.getJSON({ compact: false }) as never)),
      );
      // Schema-valid and ids unique.
      const root = clients[0]?.tiptap.state.doc;
      root?.check();
      const ids: string[] = [];
      root?.descendants((node) => {
        const id = node.attrs["id"];
        if (typeof id === "string") ids.push(id);
      });
      expect(new Set(ids).size).toBe(ids.length);
    }, 20_000);
  }
});
