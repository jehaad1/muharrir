import { lang, say, setLang, setTheme, theme } from "../lib/state.ts";
import { GitHubMark, Icon, Mark } from "./icons.tsx";
import { SearchButton } from "./search.tsx";
import { T } from "./text.tsx";

export const REPOSITORY = "https://github.com/jehaad1/muharrir";

export function Header(props: { readonly over?: boolean; readonly menu?: () => void }) {
  const over = props.over === true;
  return (
    <header class={over ? "top over" : "top"}>
      {props.menu ? (
        <button
          type="button"
          class="tool only-narrow"
          aria-label={say("Contents", "المحتويات")}
          onClick={() => props.menu?.()}
        >
          <Icon name="menu" />
        </button>
      ) : null}
      <a class="brand" href="/" aria-label={say("Muharrir, home", "محرّر، الصفحة الأولى")}>
        <Mark />
        <span class="brand-name">
          <T en="Muharrir" ar="محرّر" />
        </span>
      </a>
      <nav class="main-nav" aria-label={say("Main", "الرئيسية")}>
        <a href="/docs/start/">
          <T en="Docs" ar="الدليل" />
        </a>
        <a href="/demos/">
          <T en="Demos" ar="أمثلة" />
        </a>
      </nav>
      <div class="tools">
        <SearchButton />
        <button
          type="button"
          class="tool words"
          lang={lang() === "ar" ? "en" : "ar"}
          onClick={() => setLang(lang() === "ar" ? "en" : "ar")}
        >
          <span class="in-en">العربية</span>
          <span class="in-ar">English</span>
        </button>
        <button
          type="button"
          class="tool"
          aria-label={
            theme() === "dark"
              ? say("Light theme", "الوضع الفاتح")
              : say("Dark theme", "الوضع الداكن")
          }
          onClick={() => setTheme(theme() === "dark" ? "light" : "dark")}
        >
          <span class="when-light">
            <Icon name="moon" />
          </span>
          <span class="when-dark">
            <Icon name="sun" />
          </span>
        </button>
        <a class="tool source" href={REPOSITORY} aria-label="GitHub">
          <GitHubMark />
        </a>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer class="foot">
      <p>
        <T en="Muharrir is MIT licensed. Made by" ar="محرّر برخصة MIT. من عمل" />{" "}
        <a href="https://github.com/jehaad1">
          <T en="Jehaad Aljohani" ar="جهاد الجهني" />
        </a>
        <T en=", and this site with" ar="، والموقع مبني بـ" />{" "}
        <a href="https://shadowjs.net" lang="en">
          ShadowJS
        </a>
        .
      </p>
      <nav aria-label={say("More", "المزيد")}>
        <a href="/demos/">
          <T en="Demos" ar="أمثلة" />
        </a>
        <a href="/compare/">
          <T en="Compare" ar="مقارنة" />
        </a>
        <a href="/brand/">
          <T en="Brand" ar="الهوية" />
        </a>
        <a href="/privacy/">
          <T en="Privacy" ar="الخصوصية" />
        </a>
        <a href="/SKILL.md">
          <T en="For coding agents" ar="لوكلاء البرمجة" />
        </a>
      </nav>
    </footer>
  );
}
