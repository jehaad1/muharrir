import { onCleanup, useEffect } from "@shadow-js/core";
import { lang, theme } from "./state.ts";

const codes = import.meta.glob<{ default: string }>("../generated/demo-code/*.json");

/** Put a running editor into `host` when it comes near the screen, and keep it in the language and theme of the page. */
export function mountDemo(host: HTMLElement, name: string, soon = false): { reset(): void } {
  let demo: Awaited<ReturnType<typeof import("../demos/_mount.ts").mountDemo>> | undefined;
  let gone = false;
  const props = () => ({ lang: lang(), theme: theme() });
  host.dataset["state"] = "loading";
  const start = async (): Promise<void> => {
    try {
      const { mountDemo: mount } = await import("../demos/_mount.ts");
      if (gone) return;
      demo = await mount(host, name);
      demo.draw(props());
      host.dataset["state"] = "ready";
    } catch {
      host.dataset["state"] = "failed";
    }
  };
  const seen = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      void start();
    },
    { rootMargin: "600px" },
  );
  if (soon) void start();
  else seen.observe(host);
  useEffect(() => {
    const next = props();
    demo?.draw(next);
  });
  onCleanup(() => {
    gone = true;
    seen.disconnect();
  });
  return { reset: () => demo?.reset(props()) };
}

/** The source of a demo, colored. */
export async function demoCode(name: string): Promise<string> {
  const load = codes[`../generated/demo-code/${name}.json`];
  return load ? (await load()).default : "";
}
