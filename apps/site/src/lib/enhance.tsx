import { onCleanup } from "@shadow-js/core";
import { render } from "@shadow-js/web";
import { Demo } from "../components/demo.tsx";
import { CopyButton } from "./code.tsx";

/** Bring a page made from Markdown to life: demos run, and code can be copied. */
export function enhance(article: HTMLElement): void {
  for (const place of article.querySelectorAll<HTMLElement>("[data-demo]")) {
    const name = place.dataset["demo"] ?? "";
    onCleanup(render(() => <Demo name={name} />, place));
  }
  for (const code of article.querySelectorAll<HTMLElement>(".code")) {
    const place = document.createElement("div");
    code.append(place);
    const text = (): string => code.querySelector("pre")?.textContent ?? "";
    onCleanup(render(() => <CopyButton text={text} />, place));
  }
}
