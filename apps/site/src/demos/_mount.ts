import "@muharrir/styles/muharrir.css";
import "../styles/demos.css";
import { type ComponentType, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { DemoProps } from "./_content.ts";

const DEMOS = import.meta.glob<{ default: ComponentType<DemoProps> }>(["./*.tsx", "!./_*.tsx"]);

/** Put a demo into `host`. The returned function draws it again in another language or theme. */
export async function mountDemo(
  host: HTMLElement,
  name: string,
): Promise<{ draw(props: DemoProps): void; reset(props: DemoProps): void }> {
  const load = DEMOS[`./${name}.tsx`];
  if (!load) throw new Error(`No demo "${name}"`);
  const { default: Demo } = await load();
  const root = createRoot(host);
  let round = 0;
  const draw = (props: DemoProps): void =>
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(Demo, { key: `${props.lang}-${round}`, ...props }),
      ),
    );
  return {
    draw,
    reset(props) {
      round += 1;
      draw(props);
    },
  };
}
