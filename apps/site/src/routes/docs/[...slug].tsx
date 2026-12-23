import { onCleanup, onMount, useEffect, useStore } from "@shadow-js/core";
import type { MetadataArgs } from "@shadow-js/dusk";
import { type LoaderArgs, notFound, useLoaderData } from "@shadow-js/router";
import { For, Show } from "@shadow-js/web";
import { Footer, Header, REPOSITORY } from "../../components/header.tsx";
import { T } from "../../components/text.tsx";
import nav from "../../generated/nav.json";
import { enhance } from "../../lib/enhance.tsx";
import { lang, say } from "../../lib/state.ts";

interface TocRow {
  readonly id: string;
  readonly text: string;
  readonly level: number;
}
interface Text {
  readonly title: string;
  readonly html: string;
  readonly toc: readonly TocRow[];
}
interface Near {
  readonly slug: string;
  readonly en: string;
  readonly ar: string;
}
interface Doc {
  readonly slug: string;
  readonly source: string;
  readonly description: string;
  readonly en: Text;
  readonly ar: Text | null;
  readonly previous: Near | null;
  readonly next: Near | null;
}

const pages = import.meta.glob<{ default: Doc }>("../../generated/pages/*.json");

export const loader = async ({ params }: LoaderArgs<"/docs/*slug", unknown>): Promise<Doc> => {
  const slug = params.slug.replace(/\/$/, "").replaceAll("/", "--");
  const load = pages[`../../generated/pages/${slug}.json`];
  if (!load) throw notFound();
  return (await load()).default;
};

export const generateMetadata = ({ loaderData }: MetadataArgs<{ slug: string }, Doc>) => ({
  title: loaderData?.en.title ?? "Docs",
  ...(loaderData?.description ? { description: loaderData.description } : {}),
});

function Toc(props: { readonly text: Text; readonly language: "en" | "ar"; readonly at: string }) {
  return (
    <ul class={`in-${props.language}`} lang={props.language}>
      <For each={props.text.toc}>
        {(row: TocRow) => (
          <li data-level={row.level}>
            <a href={`#${row.id}`} aria-current={props.at === row.id ? "true" : undefined}>
              {row.text}
            </a>
          </li>
        )}
      </For>
    </ul>
  );
}

export default function DocPage() {
  const data = useLoaderData<Doc>();
  const doc = data() as Doc;
  let side: HTMLElement | undefined;
  let article: HTMLElement | undefined;
  const [open, setOpen] = useStore(false);
  const [at, setAt] = useStore("");
  onMount(() => {
    if (!article) return;
    enhance(article);
    // Only the list moves, never the page.
    const here = side?.querySelector<HTMLElement>("[aria-current='page']");
    if (side && here) side.scrollTop = here.offsetTop - side.clientHeight / 2;
    // The heading that was passed last is the current one.
    const heads = [...article.querySelectorAll<HTMLElement>("h2[id], h3[id]")];
    let frame = 0;
    const read = (): void => {
      frame = 0;
      const passed = heads.filter(
        (h) => h.offsetParent !== null && h.getBoundingClientRect().top < 140,
      );
      setAt(passed.at(-1)?.id ?? "");
    };
    const onScroll = (): void => {
      if (frame === 0) frame = requestAnimationFrame(read);
    };
    addEventListener("scroll", onScroll, { passive: true });
    onCleanup(() => removeEventListener("scroll", onScroll));
  });
  onMount(() => {
    const close = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    addEventListener("keydown", close);
    onCleanup(() => removeEventListener("keydown", close));
  });
  useEffect(() => {
    document.documentElement.toggleAttribute("data-menu", open());
  });
  const list = doc.en.toc.length > 1;
  return (
    <div class="docs">
      <Header menu={() => setOpen((v) => !v)} />
      <div class="docs-grid">
        <aside class="side" ref={side} data-open={open()}>
          <nav aria-label={say("Docs", "الدليل")}>
            <For each={nav}>
              {(group: (typeof nav)[number]) => (
                <section>
                  <h2>
                    <T en={group.en} ar={group.ar} />
                  </h2>
                  <ul>
                    <For each={group.pages}>
                      {(page: Near) => (
                        <li>
                          <a
                            href={`/docs/${page.slug}/`}
                            aria-current={page.slug === doc.slug ? "page" : undefined}
                          >
                            <T en={page.en} ar={page.ar} />
                          </a>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </nav>
        </aside>
        <button
          type="button"
          class="veil"
          tabindex="-1"
          aria-label={say("Close the contents", "أغلق المحتويات")}
          hidden={!open()}
          onClick={() => setOpen(false)}
        />
        <main id="content">
          <article ref={article}>
            <Show when={doc.ar === null}>
              <p class="only-en in-ar" lang="ar">
                هذه الصفحة متاحة بالإنجليزية فقط.
              </p>
            </Show>
            <div
              class="prose in-en"
              lang="en"
              dir="ltr"
              innerHTML={doc.en.html}
              hidden={doc.ar === null ? false : undefined}
              data-only={doc.ar === null}
            />
            <Show when={doc.ar}>
              <div class="prose in-ar" lang="ar" dir="rtl" innerHTML={doc.ar?.html ?? ""} />
            </Show>
          </article>
          <div class="page-end">
            <a
              href={`${REPOSITORY}/edit/main/${lang() === "ar" && doc.ar ? doc.source.replace("docs/guide/", "docs/guide/ar/") : doc.source}`}
            >
              <T en="Edit this page" ar="عدّل هذه الصفحة" />
            </a>
            <a href={`/docs/${doc.slug}.md`}>
              <T en="Read as Markdown" ar="اقرأها بصيغة Markdown" />
            </a>
          </div>
          <nav class="near" aria-label={say("Next pages", "صفحات أخرى")}>
            <Show when={doc.previous}>
              <a rel="prev" href={`/docs/${doc.previous?.slug}/`}>
                <small>
                  <T en="Previous" ar="السابق" />
                </small>
                <T en={doc.previous?.en ?? ""} ar={doc.previous?.ar ?? ""} />
              </a>
            </Show>
            <Show when={doc.next}>
              <a rel="next" href={`/docs/${doc.next?.slug}/`}>
                <small>
                  <T en="Next" ar="التالي" />
                </small>
                <T en={doc.next?.en ?? ""} ar={doc.next?.ar ?? ""} />
              </a>
            </Show>
          </nav>
        </main>
        <aside class="toc" aria-label={say("On this page", "في هذه الصفحة")}>
          <Show when={list}>
            <h2>
              <T en="On this page" ar="في هذه الصفحة" />
            </h2>
            <Toc text={doc.en} language="en" at={at()} />
            <Toc text={doc.ar ?? doc.en} language="ar" at={at()} />
          </Show>
        </aside>
      </div>
      <Footer />
    </div>
  );
}
