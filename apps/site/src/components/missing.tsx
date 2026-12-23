import { Footer, Header } from "./header.tsx";
import { openSearch } from "./search.tsx";
import { T } from "./text.tsx";

/** Shown for every address that has no page. */
export function Missing() {
  return (
    <>
      <Header />
      <main id="content" class="plain">
        <h1>
          <T en="There is no page here" ar="لا توجد صفحة هنا" />
        </h1>
        <p>
          <T
            en="The address may be old, or have a typo. Search the docs or start from the first page."
            ar="ربما كان العنوان قديمًا أو فيه خطأ. ابحث في الدليل أو ابدأ من الصفحة الأولى."
          />
        </p>
        <p class="page-end">
          <button type="button" class="button" onClick={openSearch}>
            <T en="Search the docs" ar="ابحث في الدليل" />
          </button>
          <a href="/">
            <T en="First page" ar="الصفحة الأولى" />
          </a>
        </p>
      </main>
      <Footer />
    </>
  );
}
