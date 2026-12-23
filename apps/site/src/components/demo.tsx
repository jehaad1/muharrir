import { onMount, useStore } from "@shadow-js/core";
import { Show } from "@shadow-js/web";
import { demoCode, mountDemo } from "../lib/demos.ts";
import { roomFor } from "../lib/room.ts";
import { say } from "../lib/state.ts";
import { Icon } from "./icons.tsx";
import { T } from "./text.tsx";

/** These bring their own frame. */
const SMALL = new Set(["comment", "mini", "inline", "chat"]);

/** A running editor, with its source one press away. */
export function Demo(props: {
  readonly name: string;
  readonly soon?: boolean;
  readonly still?: { readonly en: string; readonly ar: string };
}) {
  let host: HTMLDivElement | undefined;
  let demo: { reset(): void } | undefined;
  const [code, setCode] = useStore<string | null>(null);
  const [showing, setShowing] = useStore(false);
  onMount(() => {
    if (host) demo = mountDemo(host, props.name, props.soon === true);
  });
  const toggle = async (): Promise<void> => {
    if (code() === null) {
      const html = await demoCode(props.name);
      setCode(() => html);
    }
    setShowing((v) => !v);
  };
  return (
    <div class="demo" data-small={SMALL.has(props.name) ? "" : undefined}>
      <div class="demo-host" style={roomFor(props.name)} ref={host} hidden={showing()}>
        <Show when={props.still}>
          <div class="prose still in-en" lang="en" innerHTML={props.still?.en ?? ""} />
          <div class="prose still in-ar" lang="ar" innerHTML={props.still?.ar ?? ""} />
        </Show>
      </div>
      <Show when={showing()}>
        <div class="demo-code" innerHTML={code() ?? ""} />
      </Show>
      <div class="demo-actions">
        <button type="button" aria-pressed={showing()} onClick={() => void toggle()}>
          <T en="Code" ar="الشفرة" />
        </button>
        <button
          type="button"
          aria-label={say("Start this example over", "ابدأ المثال من جديد")}
          onClick={() => demo?.reset()}
        >
          <Icon name="reset" />
        </button>
      </div>
    </div>
  );
}
