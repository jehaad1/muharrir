import type { DomMentionRef } from "@muharrir/expo";

/**
 * The host side of the bridge: plain async functions the webview may call. Replace the bodies with your backend
 * (Convex actions, REST…). Nothing here may return a function, `Date`, `File` or a cyclic value.
 */

/** Step one of a two-step upload: your server returns a pre-signed PUT URL and the public URL of the object. */
export async function signUpload(meta: {
  readonly name: string;
  readonly size: number;
  readonly mime: string;
}): Promise<{ url: string; publicUrl: string }> {
  const res = await fetch("https://your-api.example/uploads/sign", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(meta),
  });
  if (!res.ok) throw new Error(`Upload signing failed (${res.status})`);
  return (await res.json()) as { url: string; publicUrl: string }; // as-ok: your API's contract
}

/** The `@` menu. */
export async function searchUsers(query: string): Promise<readonly DomMentionRef[]> {
  const res = await fetch(`https://your-api.example/users?q=${encodeURIComponent(query)}`);
  return res.ok ? ((await res.json()) as DomMentionRef[]) : []; // as-ok: your API's contract
}

/** A fresh short-lived token for the AI proxy the webview calls itself (the model key never leaves the proxy). */
export async function getAuthToken(): Promise<string | null> {
  return null; // e.g. Clerk: `await getToken()`
}

/** Persist the document (debounced by the editor; a rejection is reported as an `error` event, typing never blocks). */
export async function savePage(id: string, json: unknown): Promise<void> {
  await fetch(`https://your-api.example/pages/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(json),
  });
}
