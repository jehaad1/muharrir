import { afterEach, beforeEach, vi } from "vitest";
import {
  createContentEngine,
  createEditor,
  createMemoryAuthority,
  type JSONObject,
  type MuharrirEditor,
  openOtSync,
} from "../src/index.ts";

const engine = createContentEngine({ preset: "blocks" });
const open: MuharrirEditor[] = [];
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
});
export const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

export interface Room {
  readonly editors: readonly MuharrirEditor[];
  /** Clients whose network is down. */
  readonly down: Set<number>;
  settle(): Promise<void>;
}

/** Editors on one document; a client in `down` cannot reach the server. */
export async function room(
  content: JSONObject,
  count = 2,
  latency = (): number => 0,
): Promise<Room> {
  const authority = createMemoryAuthority(engine.compiled.schema, engine.load(content).json);
  const down = new Set<number>();
  const editors: MuharrirEditor[] = [];
  for (let i = 0; i < count; i++) {
    const wire = async <R>(run: () => Promise<R>): Promise<R> => {
      await new Promise((r) => setTimeout(r, latency()));
      if (down.has(i)) throw new Error("network");
      return run();
    };
    const sync = await openOtSync({
      transport: {
        load: () => authority.load(),
        submit: (v, s, c) => wire(() => authority.submit(v, s, c)),
        pull: (v) => wire(() => authority.pull(v)),
        subscribe: (cb) => authority.subscribe(cb),
      },
      clientId: `c${i}`,
      retryMs: { min: 2, max: 10 },
    });
    const e = createEditor({ preset: "blocks", sync });
    const el = document.createElement("div");
    document.body.append(el);
    e.mount(el);
    open.push(e);
    editors.push(e);
  }
  await pass(20);
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 500; round++) {
      await pass(8);
      if (editors.every((e) => e.sync?.pending.getSnapshot() === 0)) break;
    }
    await pass(40);
  };
  return { editors, down, settle };
}
