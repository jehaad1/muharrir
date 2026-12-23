import { createEditor, type JSONObject, type MuharrirEditor } from "@muharrir/core";
import { seededRandom } from "@muharrir/testing";
import * as Y from "yjs";
import { type YjsSync, yjsSync } from "../src/index.ts";

export { seededRandom };
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Deliver updates between documents like a hostile network: delay, duplicate, reorder, partition. */
export function bridge(
  docs: readonly Y.Doc[],
  rand: () => number,
  net: { partitioned: boolean } = { partitioned: false },
  hostile = true,
): { drain(): Promise<void> } {
  const queue: Promise<void>[] = [];
  const held: { to: Y.Doc; update: Uint8Array }[] = [];
  const deliver = (to: Y.Doc, update: Uint8Array): void => {
    Y.applyUpdate(to, update, "remote");
  };
  for (const from of docs) {
    from.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "remote") return;
      for (const to of docs) {
        if (to === from) continue;
        const copies = hostile && rand() < 0.15 ? 2 : 1; // duplicate delivery
        for (let i = 0; i < copies; i++) {
          if (net.partitioned) held.push({ to, update });
          else
            queue.push(
              sleep(hostile ? Math.floor(rand() * 5) : 0).then(() => {
                if (net.partitioned) held.push({ to, update });
                else deliver(to, update);
              }),
            );
        }
      }
    });
  }
  return {
    async drain() {
      net.partitioned = false;
      for (const h of held.splice(0)) deliver(h.to, h.update);
      await Promise.all(queue.splice(0));
      for (const h of held.splice(0)) deliver(h.to, h.update);
    },
  };
}

export interface Client {
  readonly doc: Y.Doc;
  readonly sync: YjsSync;
  readonly editor: MuharrirEditor;
}

/** An editor on a fresh Y.Doc. */
export function client(
  options: {
    seed?: { creator: boolean; content: () => JSONObject };
    user?: { id: string; name: string };
    version?: { schema: number };
  } = {},
): Client {
  const doc = new Y.Doc();
  const sync = yjsSync({ doc, ...options });
  const editor = createEditor({
    preset: "blocks",
    sync,
    ...(options.user ? { user: options.user } : {}),
  });
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  return { doc, sync, editor };
}

/** Random edit for fuzzing (copied intent from the core OT fuzz). */
export function randomEdit(e: MuharrirEditor, rand: () => number): void {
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
    // an edit that is invalid in the current state is a no-op keystroke
  }
}
