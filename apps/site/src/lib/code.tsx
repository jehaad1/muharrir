import { useStore } from "@shadow-js/core";
import { Icon } from "../components/icons.tsx";
import { say } from "./state.ts";

export function CopyButton(props: { readonly text: () => string }) {
  const [copied, setCopied] = useStore(false);
  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(props.text());
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button
      type="button"
      class="copy"
      aria-label={copied() ? say("Copied", "نُسخت") : say("Copy the code", "انسخ الشفرة")}
      onClick={() => void copy()}
    >
      <Icon name={copied() ? "check" : "copy"} />
    </button>
  );
}

/** Colored code with a copy button. `html` is made at build time. */
export function Code(props: { readonly html: string }) {
  let box: HTMLDivElement | undefined;
  return (
    <div class="code-box">
      <div ref={box} innerHTML={props.html} />
      <CopyButton text={() => box?.querySelector("pre")?.textContent ?? ""} />
    </div>
  );
}
