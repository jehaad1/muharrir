import { useStore } from "@shadow-js/core";

export type Lang = "en" | "ar";
export type Theme = "light" | "dark";

/** The language and the theme are state of the page, never part of its address. */
const [lang, writeLang] = useStore<Lang>("en");
const [theme, writeTheme] = useStore<Theme>("light");

export { lang, theme };

const keep = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be closed (private windows). The choice then lasts for this page.
  }
};

/** Take over what `boot.js` decided before the first paint. */
export function adoptPage(): void {
  const root = document.documentElement;
  writeLang(root.lang === "ar" ? "ar" : "en");
  writeTheme(root.dataset["theme"] === "dark" ? "dark" : "light");
}

export function setLang(next: Lang): void {
  const root = document.documentElement;
  root.lang = next;
  root.dir = next === "ar" ? "rtl" : "ltr";
  keep("lang", next);
  writeLang(next);
}

export function setTheme(next: Theme): void {
  document.documentElement.dataset["theme"] = next;
  keep("theme", next);
  writeTheme(next);
}

/** Text for an attribute: follows the language. */
export const say = (en: string, ar: string): string => (lang() === "ar" ? ar : en);
