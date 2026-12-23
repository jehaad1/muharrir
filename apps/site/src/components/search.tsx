import { onCleanup, onMount, useEffect, useStore } from "@shadow-js/core";
import { For, Show } from "@shadow-js/web";
import { lang, say } from "../lib/state.ts";
import { Icon } from "./icons.tsx";
import { T } from "./text.tsx";

type Row = readonly [href: string, page: string, heading: string, text: string];

/** One form for the letters people type differently: no diacritics, no accents, one alef, one yaa. */
export const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replaceAll(/[\p{M}\u0640]/gu, "")
    .replaceAll(/[إأآٱ]/g, "ا")
    .replaceAll("ى", "ي")
    .replaceAll("ة", "ه")
    .toLowerCase();

const [isOpen, setOpen] = useStore(false);

export const openSearch = (): void => void setOpen(true);

export function SearchButton() {
  return (
    <button
      type="button"
      class="tool search-button"
      aria-label={say("Search the docs", "ابحث في الدليل")}
      onClick={() => setOpen(true)}
    >
      <Icon name="search" />
      <span class="search-word">
        <T en="Search" ar="بحث" />
      </span>
    </button>
  );
}

function rank(rows: readonly Row[], query: string): readonly Row[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return rows
    .map((row) => {
      const [title, heading, text] = [fold(row[1]), fold(row[2]), fold(row[3])];
      let score = 0;
      for (const w of words) {
        const s =
          (heading === "" && title.startsWith(w) ? 12 : 0) +
          (heading === "" && title.includes(w) ? 8 : 0) +
          (heading.includes(w) ? 6 : 0) +
          (text.includes(w) ? 1 : 0);
        if (s === 0 && !title.includes(w)) return { row, score: 0 };
        score += s;
      }
      return { row, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.row);
}

export function Search() {
  let dialog: HTMLDialogElement | undefined;
  let input: HTMLInputElement | undefined;
  const [query, setQuery] = useStore("");
  const [at, setAt] = useStore(0);
  const [index, setIndex] = useStore<{ lang: string; rows: readonly Row[] } | null>(null);
  const [failed, setFailed] = useStore(false);
  const hits = () => rank(index()?.rows ?? [], query());

  const load = async (): Promise<void> => {
    const want = lang();
    if (index()?.lang === want) return;
    try {
      const response = await fetch(`/search/${want}.json`);
      if (!response.ok) throw new Error(String(response.status));
      const rows = (await response.json()) as readonly Row[];
      setIndex(() => ({ lang: want, rows }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    if (!dialog) return;
    if (isOpen()) {
      if (!dialog.open) dialog.showModal();
      input?.select();
      void load();
    } else if (dialog.open) dialog.close();
  });

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const typing =
        target?.closest("input, textarea, [contenteditable='true'], .muharrir-root") != null;
      if (
        (e.key === "k" && (e.metaKey || e.ctrlKey) && !typing) ||
        (e.key === "/" && !typing && !isOpen())
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => document.removeEventListener("keydown", onKey));
  });

  const go = (row: Row | undefined): void => {
    if (!row) return;
    setOpen(false);
    location.assign(row[0]);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.isComposing) return;
    const n = hits().length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (n > 0) setAt((i) => (i + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      document.getElementById(`hit-${at()}`)?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(hits()[at()]);
    }
  };
  return (
    <dialog
      class="search"
      ref={dialog}
      aria-label={say("Search the docs", "ابحث في الدليل")}
      onClose={() => setOpen(false)}
      onClick={(e: MouseEvent) => {
        if (e.target === dialog) setOpen(false);
      }}
    >
      <div class="search-field">
        <Icon name="search" />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={hits().length > 0}
          aria-controls="hits"
          aria-activedescendant={hits().length > 0 ? `hit-${at()}` : undefined}
          aria-label={say("Search the docs", "ابحث في الدليل")}
          placeholder={say("Tables, uploads, right to left", "جداول، رفع، تعليقات")}
          autocomplete="off"
          spellcheck={false}
          dir="auto"
          value={query()}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          class="tool"
          aria-label={say("Close", "إغلاق")}
          onClick={() => setOpen(false)}
        >
          <Icon name="close" />
        </button>
      </div>
      <ul id="hits" role="listbox" aria-label={say("Results", "النتائج")}>
        <For each={hits()}>
          {(row: Row, i: () => number) => (
            <li
              role="option"
              id={`hit-${i()}`}
              aria-selected={i() === at()}
              onPointerMove={() => setAt(i())}
            >
              <a href={row[0]} tabindex="-1" onClick={() => setOpen(false)}>
                <strong dir="auto">{row[2] || row[1]}</strong>
                <span dir="auto">{row[2] ? row[1] : row[3].slice(0, 90)}</span>
              </a>
            </li>
          )}
        </For>
      </ul>
      <Show when={failed()}>
        <p class="search-note" role="status">
          <T
            en="The search index did not load. Check your connection and open search again."
            ar="لم يُحمَّل فهرس البحث. تحقق من اتصالك ثم افتح البحث من جديد."
          />
        </p>
      </Show>
      <Show when={!failed() && query().trim() !== "" && index() !== null && hits().length === 0}>
        <p class="search-note" role="status">
          <T
            en="No page has all of these words. Try fewer."
            ar="لا توجد صفحة فيها كل هذه الكلمات. جرّب كلمات أقل."
          />
        </p>
      </Show>
    </dialog>
  );
}
