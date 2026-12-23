import type { Env } from "../registry/types.ts";

interface GlobalProbe {
  readonly document?: Document;
  readonly navigator?: { readonly platform?: string; readonly product?: string };
}

/** DOM-optional capability probe: the one place `core` looks at ambient globals. */
export function detectEnv(overrides?: { readonly document?: Document | null }): Env {
  const g = globalThis as unknown as GlobalProbe; // as-ok: capability probe of ambient globals
  const document =
    overrides && "document" in overrides ? (overrides.document ?? null) : (g.document ?? null);
  const platform: Env["platform"] =
    g.navigator?.product === "ReactNative" ? "native-webview" : document ? "web" : "node";
  return { document, platform, isMac: /Mac|iPhone|iPad/i.test(g.navigator?.platform ?? "") };
}
