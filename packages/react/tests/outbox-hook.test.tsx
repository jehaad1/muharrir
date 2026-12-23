import { type ChatMessage, type JSONObject, memoryKeyValue } from "@muharrir/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { browserConnectivity, useOutbox } from "../src/index.ts";

const msg = (key: string): ChatMessage => ({
  json: { type: "doc", content: [{ type: "paragraph" }] } as JSONObject,
  markdown: key,
  text: key,
  attachments: [],
  mentions: [],
  idempotencyKey: key,
});

describe("EC-CHT-20 · useOutbox", () => {
  it("queues optimistically, delivers once even under StrictMode, and empties the list", async () => {
    const sent: string[] = [];
    const store = memoryKeyValue();
    const { result } = renderHook(
      () =>
        useOutbox({
          store,
          key: "c1",
          send: async (m) => {
            await new Promise((r) => setTimeout(r, 5));
            sent.push(m.idempotencyKey);
          },
        }),
      { wrapper: StrictMode },
    );
    await act(async () => {
      await result.current.enqueue(msg("a"));
      await result.current.enqueue(msg("b"));
    });
    expect(result.current.items.map((i) => i.id)).toContain("b");
    await waitFor(() => expect(result.current.items).toHaveLength(0));
    expect(sent).toEqual(["a", "b"]);
  });

  it("a failing head is visible (error, attempts) and can be discarded", async () => {
    const store = memoryKeyValue();
    const { result } = renderHook(() =>
      useOutbox({
        store,
        key: "c1",
        maxAttempts: 1,
        send: () => Promise.reject(new Error("403")),
      }),
    );
    await act(async () => {
      await result.current.enqueue(msg("a"));
    });
    await waitFor(() => expect(result.current.items[0]?.status).toBe("failed"));
    expect(result.current.items[0]?.error).toBe("403");
    await act(async () => {
      await result.current.discard("a");
    });
    expect(result.current.items).toHaveLength(0);
  });

  it("browserConnectivity follows the online / offline events", () => {
    const listeners = new Map<string, () => void>();
    const win = {
      navigator: { onLine: false },
      addEventListener: (type: string, fn: () => void) => void listeners.set(type, fn),
      removeEventListener: (type: string) => void listeners.delete(type),
    };
    const link = browserConnectivity(win as Parameters<typeof browserConnectivity>[0]);
    const seen: boolean[] = [];
    const off = link.subscribe((o) => seen.push(o));
    expect(link.get()).toBe(false);
    listeners.get("online")?.();
    listeners.get("offline")?.();
    off();
    expect(seen).toEqual([true, false]);
    expect(listeners.size).toBe(0);
  });
});
