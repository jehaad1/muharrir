/** One parsed Server-Sent Event (`data` lines joined with `\n`). */
export interface SseEvent {
  readonly event: string | null;
  readonly data: string;
}

/**
 * Incremental SSE parser: feed arbitrary byte chunks (split anywhere, even inside a UTF-8 sequence or a `\r\n`),
 * get complete events. Comment lines (`: OPENROUTER PROCESSING` keep-alives) are dropped.
 */
export function createSseParser(): {
  push(chunk: Uint8Array | string): SseEvent[];
  end(): SseEvent[];
} {
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let event: string | null = null;
  let data: string[] = [];
  const out: SseEvent[] = [];

  const flush = (): void => {
    if (data.length > 0) out.push({ event, data: data.join("\n") });
    event = null;
    data = [];
  };
  const line = (raw: string): void => {
    if (raw === "") {
      flush();
      return;
    }
    if (raw.startsWith(":")) return; // comment / keep-alive
    const colon = raw.indexOf(":");
    const field = colon === -1 ? raw : raw.slice(0, colon);
    let value = colon === -1 ? "" : raw.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
  };
  const drain = (final: boolean): void => {
    // Normalize CRLF / CR to LF; a trailing lone CR may be half of a CRLF split across chunks.
    let text = buffer;
    if (!final && text.endsWith("\r")) text = text.slice(0, -1);
    const held = buffer.length - text.length;
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    buffer = (lines.pop() ?? "") + (held ? "\r" : "");
    for (const l of lines) line(l);
    if (final) {
      if (buffer !== "") line(buffer);
      buffer = "";
      flush();
    }
  };
  return {
    push(chunk) {
      buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
      drain(false);
      return out.splice(0);
    },
    end() {
      buffer += decoder.decode();
      drain(true);
      return out.splice(0);
    },
  };
}
