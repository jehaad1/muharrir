import type { Metadata } from "@shadow-js/dusk";
import { For } from "@shadow-js/web";
import { Footer, Header } from "../components/header.tsx";
import { T } from "../components/text.tsx";

export const metadata: Metadata = {
  title: "Compare",
  description:
    "How Muharrir differs from BlockNote and Tiptap, with sources, and when to pick them instead.",
};

const SOURCES = [
  ["BlockNote pricing", "https://www.blocknotejs.org/pricing"],
  ["@blocknote/core on npm", "https://www.npmjs.com/package/@blocknote/core"],
  ["@blocknote/xl-ai on npm", "https://www.npmjs.com/package/@blocknote/xl-ai"],
  ["Tiptap pricing", "https://tiptap.dev/pricing"],
  ["Tiptap comments", "https://tiptap.dev/docs/comments/getting-started/overview"],
] as const;

export default function Compare() {
  return (
    <>
      <Header />
      <main id="content" class="plain prose">
        <h1>
          <T en="Muharrir, BlockNote and Tiptap" ar="محرّر وBlockNote وTiptap" />
        </h1>
        <p>
          <T
            en="Muharrir is built on Tiptap's open source core, which is excellent. The difference is in what sits on top of it, and in who pays for it."
            ar="بُني محرّر على نواة Tiptap المفتوحة، وهي ممتازة. الفرق فيما فوقها، وفيمن يدفع ثمنه."
          />
        </p>
        <h2>
          <T en="Pick Muharrir when" ar="اختر محرّر إذا" />
        </h2>
        <ul>
          <li>
            <T
              en="People write in Arabic, or mix Arabic and English in one line."
              ar="كان الناس يكتبون بالعربية، أو يمزجونها بالإنجليزية في سطر واحد."
            />
          </li>
          <li>
            <T
              en="You want comments, AI, Word files and databases without a subscription or a GPL license."
              ar="كنت تريد التعليقات والذكاء الاصطناعي وملفات Word وقواعد البيانات دون اشتراك أو رخصة GPL."
            />
          </li>
          <li>
            <T
              en="The same document has to open in a comment box and in a full page."
              ar="كان المستند نفسه يُفتح في مربع تعليق وفي صفحة كاملة."
            />
          </li>
        </ul>
        <h2>
          <T en="Pick BlockNote when" ar="اختر BlockNote إذا" />
        </h2>
        <ul>
          <li>
            <T
              en="You want an editor that many teams have used for years, installed from npm today."
              ar="كنت تريد محرّرًا استخدمته فرق كثيرة لسنوات، وتثبّته اليوم من npm."
            />
          </li>
          <li>
            <T
              en="Your project is GPL, or the Business license fits your budget."
              ar="كان مشروعك برخصة GPL، أو كانت رخصة Business تناسب ميزانيتك."
            />
          </li>
        </ul>
        <h2>
          <T en="Pick Tiptap when" ar="اختر Tiptap إذا" />
        </h2>
        <ul>
          <li>
            <T
              en="You work in Vue or Svelte. Muharrir is for React only."
              ar="كنت تعمل بـ Vue أو Svelte، فمحرّر لـ React فقط."
            />
          </li>
          <li>
            <T
              en="You want a hosted service for documents, with support, or tracked changes."
              ar="كنت تريد خدمة مستضافة للمستندات مع دعم فني، أو تتبّع التغييرات."
            />
          </li>
          <li>
            <T
              en="You want to design every part of the interface from nothing."
              ar="كنت تريد تصميم كل جزء من الواجهة من الصفر."
            />
          </li>
        </ul>
        <h2>
          <T en="Where Muharrir is behind" ar="ما ينقص محرّر" />
        </h2>
        <p>
          <T
            en="It is new. It is not on npm yet, it has no hosted service, and it has not been through an outside security review."
            ar="هو جديد. لم يُنشر على npm بعد، وليست له خدمة مستضافة، ولم يخضع لمراجعة أمنية من جهة خارجية."
          />
        </p>
        <h2>
          <T en="Sources" ar="المصادر" />
        </h2>
        <p>
          <T
            en="Read on December 23, 2026. Prices and licenses change, so check them again before you decide."
            ar="قُرئت في 23 ديسمبر 2026. الأسعار والرخص تتغير، فراجعها قبل أن تقرر."
          />
        </p>
        <ul lang="en" dir="ltr">
          <For each={SOURCES}>
            {(source: (typeof SOURCES)[number]) => (
              <li>
                <a href={source[1]}>{source[0]}</a>
              </li>
            )}
          </For>
        </ul>
      </main>
      <Footer />
    </>
  );
}
