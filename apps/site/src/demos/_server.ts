import type { AIProvider, AIStreamEvent } from "@muharrir/ai";
import type { PresenceRecord, PresenceTransport } from "@muharrir/collab";
import type { Transport, Uploader } from "@muharrir/core";

/** Stand-ins for your own backend, so that every demo runs in the page with no account and no network. */
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Uploads stay in this tab. Your app returns a signed address from its server instead. */
export function pageUploads(): { uploader: Uploader; transport: Transport } {
  const files = new Map<string, string>();
  return {
    uploader: {
      sign: async (meta) => {
        const url = `https://uploads.invalid/${meta.key}`;
        return { url, publicUrl: url };
      },
      resolveUrl: async (src) => files.get(src) ?? src,
    },
    transport: async ({ url, body }, progress) => {
      for (const part of [0.3, 0.7, 1]) {
        await pause(150);
        progress(body.size * part, body.size);
      }
      files.set(url, URL.createObjectURL(body));
      return { status: 200 };
    },
  };
}

/** A tiny scripted model. Your app calls a real one through your own proxy. */
export function pageModel(arabic: boolean): AIProvider {
  const lines = arabic
    ? {
        ghost: " قبل أن تصل السفينة إلى الميناء.",
        rewrite: "وصلت السفينة عند الفجر، ولم يكن في الميناء أحد.",
        explain: "يقول المقطع إن السفينة وصلت مبكرًا قبل أن يستعد أحد.",
        write: "كان الميناء هادئًا. أطفأ الحارس مصباحه ونظر إلى البحر.",
        other: "The ship arrived at dawn, and the harbor was empty.",
      }
    : {
        ghost: " before the ship came into the harbor.",
        rewrite: "The ship arrived at dawn, and the harbor was empty.",
        explain: "The passage says the ship came early, before anyone was ready.",
        write: "The harbor was quiet. The guard put out his lamp and looked at the sea.",
        other: "وصلت السفينة عند الفجر، ولم يكن في الميناء أحد.",
      };
  return {
    async *stream(request, { signal }): AsyncGenerator<AIStreamEvent> {
      yield { type: "start", requestId: request.requestId, model: "demo" };
      const task = (request.messages.at(-1)?.content ?? "").split("<document>")[0] ?? "";
      const text =
        request.feature === "ghost"
          ? lines.ghost
          : /translate/i.test(task)
            ? lines.other
            : /explain|summar/i.test(task)
              ? lines.explain
              : /rewrite|short|expand|grammar|tone|improve/i.test(task)
                ? lines.rewrite
                : lines.write;
      for (const word of text.split(/(?<=\s)(?=\S)/)) {
        if (signal.aborted) return;
        await pause(45);
        yield { type: "text", delta: word };
      }
      yield { type: "finish", reason: "stop" };
    },
  };
}

/** Who is here, shared by the editors on this page. */
export function pagePresence(): PresenceTransport {
  const records = new Map<string, PresenceRecord>();
  const watchers = new Set<(all: readonly PresenceRecord[]) => void>();
  const tell = (): void => {
    for (const watch of watchers) watch([...records.values()]);
  };
  return {
    publish: (record) => {
      records.set(record.userId, record);
      tell();
    },
    watch: (watch) => {
      watchers.add(watch);
      watch([...records.values()]);
      return () => watchers.delete(watch);
    },
    leave: (id) => {
      records.delete(id);
      tell();
    },
  };
}
