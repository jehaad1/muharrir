// @vitest-environment jsdom
import {
  build,
  createContentEngine,
  createEditor,
  createMemoryAuthority,
  type JSONObject,
  type MuharrirEditor,
  type PresenceAdapter,
  type SyncAdapter,
} from "@muharrir/core";
import { afterEach, describe, expect, it } from "vitest";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { convexSync, transportPresence, type YProviderLike, yjsSync } from "../src/index.ts";
import { sleep } from "./helpers.ts";

const { doc, p, text } = build;
const open: MuharrirEditor[] = [];
afterEach(() => {
  for (const e of open.splice(0)) e.destroy();
  document.body.replaceChildren();
});

/** One person: an editor, their line to the server, and what their adapter reported. */
interface Person {
  readonly editor: MuharrirEditor;
  readonly sync: SyncAdapter;
  /** Pull the plug / plug it in again. */
  line(up: boolean): void;
  /** The server takes nothing from them any more. */
  refuse(): void;
}
interface Room {
  readonly ada: Person;
  readonly bob: Person;
  /** What the server holds, as plain text. */
  stored(): string;
}

function mount(sync: SyncAdapter, id: string, content?: JSONObject): MuharrirEditor {
  const editor = createEditor({
    preset: "blocks",
    sync,
    user: { id, name: id },
    ...(content ? { content } : {}),
  });
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  open.push(editor);
  return editor;
}

/** A Yjs server and a provider for each client that behaves like y-websocket: no acknowledgement, a state exchange on every connect. */
async function yjsRoom(content: JSONObject): Promise<Room> {
  const server = new Y.Doc();
  const states = new Awareness(server);
  const lines = new Set<{ readonly doc: Y.Doc; readonly awareness: Awareness }>();
  const join = (id: string, creator: boolean): Person => {
    const mine = new Y.Doc();
    const awareness = new Awareness(mine);
    const listeners = new Map<string, Set<(...args: never[]) => void>>();
    const emit = (event: string, arg: unknown): void => {
      for (const l of listeners.get(event) ?? []) l(arg as never); // as-ok: a loosely typed emitter
    };
    const self = { doc: mine, awareness };
    let up = false;
    let refused = false;
    const provider = {
      awareness,
      synced: false,
      on(event: string, l: (...args: never[]) => void) {
        listeners.set(event, (listeners.get(event) ?? new Set()).add(l));
      },
      off(event: string, l: (...args: never[]) => void) {
        listeners.get(event)?.delete(l);
      },
    };
    mine.on("update", (u: Uint8Array, origin: unknown) => {
      if (!up || refused || origin === provider) return;
      Y.applyUpdate(server, u, self);
    });
    server.on("update", (u: Uint8Array, origin: unknown) => {
      if (up && origin !== self) Y.applyUpdate(mine, u, provider);
    });
    awareness.on(
      "update",
      (c: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (!up || origin === provider) return;
        const update = encodeAwarenessUpdate(awareness, [...c.added, ...c.updated, ...c.removed]);
        applyAwarenessUpdate(states, update, self);
        for (const other of lines)
          if (other !== self) applyAwarenessUpdate(other.awareness, update, provider);
      },
    );
    const line = (on: boolean): void => {
      up = on;
      provider.synced = false;
      if (!on) {
        lines.delete(self);
        emit("sync", false);
        emit("status", { status: "disconnected" });
        return;
      }
      lines.add(self);
      emit("status", { status: "connected" });
      Y.applyUpdate(server, Y.encodeStateAsUpdate(mine, Y.encodeStateVector(server)), self);
      Y.applyUpdate(mine, Y.encodeStateAsUpdate(server, Y.encodeStateVector(mine)), provider);
      provider.synced = true;
      emit("sync", true);
    };
    const sync = yjsSync({
      doc: mine,
      provider: provider satisfies YProviderLike,
      user: { id, name: id },
      seed: { creator, content: () => content },
    });
    const editor = mount(sync, id);
    line(true);
    return {
      editor,
      sync,
      line,
      refuse: () => {
        refused = true;
        emit("authenticationFailed", { reason: "permission-denied" });
      },
    };
  };
  const ada = join("ada", true);
  const bob = join("bob", false);
  return {
    ada,
    bob,
    stored: () =>
      server
        .getXmlFragment("muharrir")
        .toString()
        .replace(/<[^>]+>/g, " "),
  };
}

async function otRoom(content: JSONObject): Promise<Room> {
  const engine = createContentEngine({ preset: "blocks" });
  const authority = createMemoryAuthority(engine.compiled.schema, engine.load(content).json);
  const records = new Map<string, Parameters<Parameters<typeof watch>[0]>[0][number]>();
  const watchers = new Set<Parameters<typeof watch>[0]>();
  const tell = (): void => {
    for (const w of watchers) w([...records.values()]);
  };
  type Watch = Parameters<typeof transportPresence>[0]["transport"]["watch"];
  const watch: Watch = (cb) => {
    watchers.add(cb);
    cb([...records.values()]);
    return () => watchers.delete(cb);
  };
  const join = async (id: string): Promise<Person> => {
    let failure: Error | null = null;
    const gate = async (): Promise<void> => {
      if (failure) throw failure;
    };
    const wakes = new Set<() => void>();
    const presence: PresenceAdapter = transportPresence({
      transport: {
        publish: (r) => {
          records.set(r.userId, r);
          tell();
        },
        watch,
        leave: (user) => {
          records.delete(user);
          tell();
        },
      },
      user: { id, name: id },
      throttleMs: 0,
    });
    const sync = await convexSync({
      api: {
        create: async () => undefined,
        async getSnapshot() {
          const { doc: at, version } = await authority.load();
          return { content: JSON.stringify(at), version };
        },
        submitSnapshot: async () => undefined,
        async submitSteps(version, steps, client) {
          await gate();
          const parsed = steps.map((x) => JSON.parse(x) as JSONObject); // as-ok: steps the client made
          const { accepted } = await authority.submit(version, parsed, client);
          return { status: accepted ? "synced" : "needs-rebase" };
        },
        async getSteps(version) {
          await gate();
          const got = await authority.pull(version);
          return { ...got, steps: got.steps.map((x) => JSON.stringify(x)) };
        },
        watch: (cb) => authority.subscribe(cb),
      },
      clientId: id,
      presence,
      retryMs: { min: 5, max: 20 },
      resilience: { offlineAfterMs: 0 },
      wake: (resync) => {
        wakes.add(resync);
        return () => wakes.delete(resync);
      },
    });
    const editor = mount(sync, id, sync.initial);
    return {
      editor,
      sync,
      line(up) {
        failure = up ? null : new Error("offline");
        for (const w of wakes) w();
      },
      refuse() {
        failure = Object.assign(new Error("no"), { status: 403 });
      },
    };
  };
  const ada = await join("ada");
  const bob = await join("bob");
  return { ada, bob, stored: () => engine.toText(authority.json()) };
}

const canon = (e: MuharrirEditor): string => JSON.stringify(e.getJSON({ compact: false }));
const blocks = (e: MuharrirEditor): string[] => e.getText().split(/\n+/);
/** Everyone has everything. */
async function agree(...people: Person[]): Promise<void> {
  await expect
    .poll(
      () =>
        new Set(people.map((x) => canon(x.editor))).size +
        people.reduce((n, x) => n + x.sync.pending.getSnapshot(), 0),
      { timeout: 3000 },
    )
    .toBe(1);
}
/** Put the caret `offset` characters into the block that holds `words`, or at its end. */
function caret(e: MuharrirEditor, words: string, offset = words.length): void {
  let at = -1;
  e.tiptap.state.doc.descendants((n, pos) => {
    if (at < 0 && n.isTextblock && n.textContent.includes(words))
      at = pos + 1 + n.textContent.indexOf(words) + offset;
    return at < 0;
  });
  expect(at, words).toBeGreaterThan(0);
  e.selection.set(at);
}
const typeAt = (e: MuharrirEditor, words: string, add: string, offset?: number): void => {
  caret(e, words, offset);
  e.tiptap.commands.insertContent(add);
};

const START = doc(
  p(text("The first line")),
  { type: "paragraph", attrs: { dir: "rtl" }, content: [text("مرحبًا بالعالم")] } as JSONObject, // as-ok: document JSON
  p(text("The last line")),
);

describe.each([
  ["Yjs", yjsRoom],
  ["OT (Convex contract)", otRoom],
] as const)("EC-SYN-04 · two people over %s", (kind, room) => {
  it("both write while the line is down: nothing is lost, and the state says what is waiting", async () => {
    const { ada, bob, stored } = await room(START);
    await agree(ada, bob);
    ada.line(false);
    bob.line(false);
    typeAt(ada.editor, "The first line", " by Ada");
    typeAt(ada.editor, "بالعالم", " الجميل");
    typeAt(bob.editor, "مرحبًا", "أهلًا و", 0);
    typeAt(bob.editor, "The last line", " by Bob");
    await sleep(30);
    for (const x of [ada, bob]) {
      expect(x.sync.pending.getSnapshot()).toBeGreaterThan(0);
      expect(x.sync.status.getSnapshot()).toBe("offline");
    }
    expect(stored()).not.toMatch(/Ada|Bob/);
    ada.line(true);
    bob.line(true);
    await agree(ada, bob);
    expect(blocks(ada.editor)).toEqual([
      "The first line by Ada",
      "أهلًا ومرحبًا بالعالم الجميل",
      "The last line by Bob",
    ]);
    expect(stored()).toContain("أهلًا ومرحبًا بالعالم الجميل");
    for (const x of [ada, bob]) {
      expect(x.sync.status.getSnapshot()).toBe("synced");
      await x.sync.flush();
    }
  });

  it("typing while connected leaves nothing waiting for ever: flush() ends", async () => {
    const { ada, bob } = await room(START);
    typeAt(ada.editor, "The first line", " one");
    typeAt(ada.editor, "one", " two");
    await agree(ada, bob);
    await ada.sync.flush();
    expect(ada.sync.pending.getSnapshot()).toBe(0);
  });

  it("two people in one Arabic paragraph: letters, marks and a split all arrive", async () => {
    const { ada, bob } = await room(START);
    await agree(ada, bob);
    ada.line(false);
    bob.line(false);
    typeAt(ada.editor, "مرحبًا", "\u064D", 6);
    caret(ada.editor, "بالعالم", 0);
    ada.editor.tiptap.commands.splitBlock();
    typeAt(bob.editor, "بالعالم", " كلّه");
    ada.line(true);
    bob.line(true);
    await agree(ada, bob);
    expect(blocks(ada.editor)).toHaveLength(4);
    expect(ada.editor.getText()).toContain("كلّه");
    expect(ada.editor.getText()).toContain("\u064D");
    const ids = ada.editor.blocks.list().map((b) => b.id);
    expect(new Set(ids).size).toBe(4);
  });

  it("one formats what the other is writing in", async () => {
    const { ada, bob } = await room(START);
    await agree(ada, bob);
    ada.line(false);
    bob.line(false);
    caret(ada.editor, "The first line", 0);
    const from = ada.editor.tiptap.state.selection.from;
    ada.editor.selection.set(from + 4, from + 9);
    ada.editor.commands.toggleBold();
    typeAt(bob.editor, "The first line", "very ", 4);
    ada.line(true);
    bob.line(true);
    await agree(ada, bob);
    expect(blocks(bob.editor)[0]).toBe("The very first line");
    // Written right at the edge of the bold word: either side is fine, the word itself is bold for both.
    expect(canon(bob.editor)).toMatch(/"bold"[^}]*}\],"text":"(very )?first"/);
  });

  it("one deletes a paragraph while the other writes in it: both see the same, the rest is whole", async () => {
    const { ada, bob } = await room(START);
    await agree(ada, bob);
    ada.line(false);
    bob.line(false);
    const second = ada.editor.blocks.list()[1];
    expect(second && ada.editor.blocks.remove(second.id)).toBeTruthy();
    typeAt(bob.editor, "بالعالم", " الآن");
    ada.line(true);
    bob.line(true);
    await agree(ada, bob);
    expect(ada.editor.getText()).toContain("The first line");
    expect(ada.editor.getText()).toContain("The last line");
  });

  it("undo takes back my own words only, also after the other one wrote in the same paragraph", async () => {
    const { ada, bob } = await room(START);
    await agree(ada, bob);
    ada.line(false);
    typeAt(ada.editor, "بالعالم", " آدا");
    typeAt(bob.editor, "مرحبًا", "بوب ", 0);
    ada.line(true);
    await agree(ada, bob);
    ada.editor.commands.undo();
    await agree(ada, bob);
    expect(blocks(bob.editor)[1]).toBe("بوب مرحبًا بالعالم");
    ada.editor.commands.undo();
    await agree(ada, bob);
    expect(bob.editor.getText()).toContain("بوب");
    ada.editor.commands.redo();
    await agree(ada, bob);
    expect(blocks(bob.editor)[1]).toBe("بوب مرحبًا بالعالم آدا");
    bob.editor.commands.undo();
    await agree(ada, bob);
    expect(blocks(ada.editor)[1]).toBe("مرحبًا بالعالم آدا");
  });

  it("EC-SYN-05 refused: read-only, the words stay, flush() says so, and the server never gets them", async () => {
    const { ada, bob, stored } = await room(START);
    await agree(ada, bob);
    const said: string[] = [];
    bob.editor.on("notice", (n) => said.push(JSON.stringify(n)));
    bob.line(false);
    typeAt(bob.editor, "The last line", " UNSENT");
    bob.refuse();
    if (kind !== "Yjs") typeAt(bob.editor, "UNSENT", "!");
    await expect.poll(() => bob.sync.status.getSnapshot()).toBe("error");
    expect(bob.editor.mode).toBe("readOnly");
    expect(bob.editor.getText()).toContain("UNSENT");
    expect(bob.sync.pending.getSnapshot()).toBeGreaterThan(0);
    await expect(bob.sync.flush()).rejects.toThrow();
    expect(said).toHaveLength(1);
    expect(stored()).not.toContain("UNSENT");
    // The one who is still allowed goes on.
    typeAt(ada.editor, "The first line", " goes on");
    await agree(ada);
    expect(stored()).toContain("goes on");
  });

  it("flush() does not hang when the editor goes away with something waiting", async () => {
    const { bob } = await room(START);
    bob.line(false);
    typeAt(bob.editor, "The last line", " late");
    const flushed = bob.sync.flush().then(
      () => "done",
      () => "refused",
    );
    bob.editor.destroy();
    expect(await Promise.race([flushed, sleep(200).then(() => "hangs")])).toBe("refused");
  });

  it("a caret inside Arabic text is drawn where it is, moves with the text, and goes when its owner goes", async () => {
    const { ada, bob } = await room(START);
    await agree(ada, bob);
    /** Text of the paragraph before the caret drawn for `id`. */
    const ahead = (e: MuharrirEditor, id: string): string | null => {
      const el = e.tiptap.view.dom.querySelector(`.muharrir-presence-caret[data-user="${id}"]`);
      const block = el?.closest("p");
      if (!el || !block) return null;
      const range = document.createRange();
      range.setStart(block, 0);
      range.setEndBefore(el);
      return range.toString();
    };
    ada.editor.focus();
    caret(ada.editor, "بالعالم", 3);
    await expect.poll(() => ahead(bob.editor, "ada")).toBe("مرحبًا بال");
    typeAt(bob.editor, "مرحبًا", "أهلًا و", 0);
    await agree(ada, bob);
    await expect.poll(() => ahead(bob.editor, "ada")).toBe("أهلًا ومرحبًا بال");
    ada.editor.destroy();
    await expect.poll(() => ahead(bob.editor, "ada")).toBeNull();
    expect(bob.sync.presence?.users.getSnapshot()).toEqual([]);
  });
});
