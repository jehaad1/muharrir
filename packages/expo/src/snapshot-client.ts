import type { JSONObject, JSONValue } from "@muharrir/core";
import { isRecord, MuharrirError } from "@muharrir/core";
import type { DomEvent } from "./props.ts";

/** Options of {@link createSnapshotClient}. */
export interface SnapshotClientOptions {
  /** Ask the webview (normally `ref.current?.requestSnapshot(requestId)`). */
  readonly send: (requestId: string) => void;
  /** Give up after this long (default 5 s). */
  readonly timeoutMs?: number;
  /** Injectable for tests. */
  readonly timers?: {
    readonly set: (fn: () => void, ms: number) => unknown;
    readonly clear: (handle: unknown) => void;
  };
}

/** Request/response over the one-way imperative handle. */
export interface SnapshotClient {
  /** Resolves with the current document JSON. Concurrent requests are independent. */
  request(): Promise<JSONObject>;
  /** Feed every `onEvent` event through here; returns `true` when it answered a pending request. */
  handle(event: DomEvent): boolean;
  /** Reject everything pending (unmount). */
  dispose(): void;
}

const isSnapshotPayload = (
  payload: JSONValue,
): payload is { requestId: string; json: JSONObject } => {
  if (!isRecord(payload)) return false;
  return typeof payload["requestId"] === "string" && isRecord(payload["json"]);
};

/**
 * Reads cross the Expo bridge as request/response: the handle returns `void`, so `requestSnapshot(id)` makes the
 * webview emit `{ name: "snapshot", payload: { requestId, json } }`. This turns that into a promise.
 *
 * @example
 * const client = createSnapshotClient({ send: (id) => ref.current?.requestSnapshot(id) });
 * <RichEditor onEvent={(e) => client.handle(e)} />;
 * const json = await client.request();
 * @since 1.0.0
 */
export function createSnapshotClient(options: SnapshotClientOptions): SnapshotClient {
  const timers = options.timers ?? {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), // as-ok: the handle we created
  };
  const pending = new Map<
    string,
    { resolve(json: JSONObject): void; reject(e: Error): void; timer: unknown }
  >();
  let counter = 0;
  return {
    request() {
      const requestId = `snap-${++counter}`;
      return new Promise<JSONObject>((resolve, reject) => {
        const timer = timers.set(() => {
          pending.delete(requestId);
          reject(
            new MuharrirError("E_IO", "The editor did not answer the snapshot request.", {
              hint: "Is the DOM component mounted?",
            }),
          );
        }, options.timeoutMs ?? 5000);
        pending.set(requestId, { resolve, reject, timer });
        try {
          options.send(requestId);
        } catch (error) {
          timers.clear(timer);
          pending.delete(requestId);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    handle(event) {
      if (event.name === "error" && isRecord(event.payload)) {
        const { requestId, code, message } = event.payload;
        const entry = typeof requestId === "string" ? pending.get(requestId) : undefined;
        if (!entry || typeof requestId !== "string") return false;
        pending.delete(requestId);
        timers.clear(entry.timer);
        entry.reject(
          new MuharrirError(code === "E_DESTROYED" ? code : "E_IO", String(message ?? code)),
        );
        return true;
      }
      if (event.name !== "snapshot" || !isSnapshotPayload(event.payload)) return false;
      const entry = pending.get(event.payload.requestId);
      if (!entry) return false;
      pending.delete(event.payload.requestId);
      timers.clear(entry.timer);
      entry.resolve(event.payload.json);
      return true;
    },
    dispose() {
      for (const [id, entry] of pending) {
        timers.clear(entry.timer);
        entry.reject(new MuharrirError("E_ABORTED", "The editor was unmounted."));
        pending.delete(id);
      }
    },
  };
}
