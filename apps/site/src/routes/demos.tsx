import { onCleanup, onMount, useStore } from "@shadow-js/core";
import type { Metadata } from "@shadow-js/dusk";
import { For, Show } from "@shadow-js/web";
import { Demo } from "../components/demo.tsx";
import { Footer, Header } from "../components/header.tsx";
import { T } from "../components/text.tsx";
import { GALLERY } from "../lib/gallery.ts";
import { say } from "../lib/state.ts";

export const metadata: Metadata = {
  title: "Demos",
  description: "Running examples of the Muharrir editor, each with its source.",
};

type Item = (typeof GALLERY)[number]["demos"][number];
const ALL = GALLERY.flatMap((g) => g.demos);

export default function Demos() {
  const [name, setName] = useStore("blocks");
  const current = (): Item => ALL.find((d) => d.name === name()) ?? (ALL[0] as Item);
  onMount(() => {
    const read = (): void => {
      const wanted = location.hash.slice(1);
      if (ALL.some((d) => d.name === wanted)) setName(wanted);
      // On a phone the names are one row: bring the chosen one into it. The page itself stays.
      const row = document.querySelector<HTMLElement>(".gallery nav");
      const here = row?.querySelector<HTMLElement>(`a[href="#${name()}"]`);
      if (row && here) {
        const [a, b] = [row.getBoundingClientRect(), here.getBoundingClientRect()];
        row.scrollBy(b.left + b.width / 2 - a.left - a.width / 2, 0);
      }
    };
    read();
    addEventListener("hashchange", read);
    onCleanup(() => removeEventListener("hashchange", read));
  });
  return (
    <>
      <Header />
      <main id="content" class="gallery">
        <nav aria-label={say("Demos", "أمثلة")}>
          <For each={GALLERY}>
            {(group: (typeof GALLERY)[number]) => (
              <section>
                <h2>
                  <T en={group.title[0]} ar={group.title[1]} />
                </h2>
                <ul>
                  <For each={group.demos}>
                    {(item: Item) => (
                      <li>
                        <a
                          href={`#${item.name}`}
                          aria-current={name() === item.name ? "true" : undefined}
                        >
                          <T en={item.title[0]} ar={item.title[1]} />
                        </a>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            )}
          </For>
        </nav>
        <Show when={current()} keyed>
          {(item: Item) => (
            <section class="gallery-stage" aria-labelledby="demo-title">
              <div class="gallery-head">
                <h1 id="demo-title">
                  <T en={item.title[0]} ar={item.title[1]} />
                </h1>
                <Show when={item.doc}>
                  <a href={`/docs/${item.doc}/`}>
                    <T en="Read the guide" ar="اقرأ الشرح" />
                  </a>
                </Show>
              </div>
              <Demo name={item.name} soon />
            </section>
          )}
        </Show>
      </main>
      <Footer />
    </>
  );
}
