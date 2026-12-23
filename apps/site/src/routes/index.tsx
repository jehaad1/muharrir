import { For, type JSX } from "@shadow-js/web";
import { Demo } from "../components/demo.tsx";
import { Footer, Header } from "../components/header.tsx";
import { T } from "../components/text.tsx";
import hero from "../generated/hero.json";
import snippets from "../generated/snippets.json";
import { Code } from "../lib/code.tsx";
import { COMPARE } from "../lib/compare.ts";
import { setLang } from "../lib/state.ts";

function Part(props: {
  readonly id: string;
  readonly title: readonly [string, string];
  readonly text: readonly [string, string];
  readonly tone?: "red" | "blue";
  readonly children: JSX.Element;
}) {
  return (
    <section class="part" data-tone={props.tone} aria-labelledby={props.id}>
      <div class="part-head">
        <h2 id={props.id}>
          <T en={props.title[0]} ar={props.title[1]} />
        </h2>
        <p>
          <T en={props.text[0]} ar={props.text[1]} />
        </p>
      </div>
      {props.children}
    </section>
  );
}

export default function Home() {
  return (
    <>
      <Header over />
      <main id="content">
        <div class="hero">
          <h1 class="halves">
            <span class="half blue" lang="en" dir="ltr">
              <span class="say">Write left to right</span>
            </span>
            <span class="half red" lang="ar" dir="rtl">
              <span class="say">واكتب من اليمين إلى اليسار</span>
            </span>
          </h1>
          <div class="halves below">
            <div class="half blue" lang="en" dir="ltr">
              <p>Muharrir is an open source text editor for React.</p>
              <a class="button" href="/docs/start/" onClick={() => setLang("en")}>
                Read the docs
              </a>
            </div>
            <div class="half red" lang="ar" dir="rtl">
              <p>محرّر نصوص مفتوح المصدر لتطبيقات React.</p>
              <a class="button" href="/docs/start/" onClick={() => setLang("ar")}>
                اقرأ الدليل
              </a>
            </div>
          </div>
        </div>
        <div class="home">
          <div class="stage">
            <Demo name="hero" soon still={hero} />
          </div>

          <Part
            id="sizes"
            title={["One document, any size", "مستند واحد بأي حجم"]}
            text={[
              "Start with a comment box. When people ask for tables and headings, change one word in your code. The document stays the same, so there is nothing to convert.",
              "ابدأ بمربع تعليق. وحين يحتاج الناس إلى جداول وعناوين غيّر كلمة واحدة في الشفرة. المستند نفسه يبقى كما هو، فلا شيء تحوّله.",
            ]}
          >
            <Demo name="presets" />
          </Part>

          <Part
            id="arabic"
            tone="red"
            title={["Arabic works from the first line", "العربية تعمل من السطر الأول"]}
            text={[
              "Each block takes its direction from its own text. Menus, tables and arrow keys follow. Search for محمد and it finds مُحَمَّدٌ.",
              "كل كتلة تأخذ اتجاهها من نصها، وتتبعها القوائم والجداول ومفاتيح الأسهم. ابحث عن محمد فيجد مُحَمَّدٌ، وعن resume فيجد résumé.",
            ]}
          >
            <Demo name="search" />
          </Part>

          <Part
            id="formats"
            title={["Take the text out as you like", "أخرج النص بالصيغة التي تريد"]}
            text={[
              "Read JSON, HTML or Markdown at any moment. If a format cannot hold something, the export says what was left out.",
              "اقرأ JSON أو HTML أو Markdown في أي لحظة. وإذا كانت الصيغة لا تتسع لشيء، يخبرك التصدير بما لم يُنقل.",
            ]}
          >
            <Demo name="markdown" />
          </Part>

          <Part
            id="together"
            tone="blue"
            title={["Two people, one page", "شخصان وصفحة واحدة"]}
            text={[
              "Type on one side and watch the other. Keep the shared copy on your own server, with Yjs, Convex or a small endpoint you write.",
              "اكتب في جهة وراقب الأخرى. النسخة المشتركة تبقى على خادمك، عبر Yjs أو Convex أو خدمة صغيرة تكتبها بنفسك.",
            ]}
          >
            <Demo name="collab" />
          </Part>

          <Part
            id="license"
            title={["The parts others charge for", "ما يبيعه غيرنا"]}
            text={[
              "Comments, AI, Word files and databases are in the same repository, under the same MIT license.",
              "التعليقات والذكاء الاصطناعي وملفات Word وقواعد البيانات في المستودع نفسه، وبرخصة MIT نفسها.",
            ]}
          >
            <div class="table compare">
              <table>
                <thead>
                  <tr>
                    <td />
                    <th scope="col">
                      <T en="Muharrir" ar="محرّر" />
                    </th>
                    <th scope="col">BlockNote</th>
                    <th scope="col">Tiptap</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={COMPARE}>
                    {(row: (typeof COMPARE)[number]) => (
                      <tr>
                        <th scope="row">
                          <T en={row.what[0]} ar={row.what[1]} />
                        </th>
                        <For each={row.cells}>
                          {(cell: readonly [string, string]) => (
                            <td>
                              <T en={cell[0]} ar={cell[1]} />
                            </td>
                          )}
                        </For>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
            <p class="after">
              <a href="/compare/">
                <T
                  en="Sources, and when to pick them instead"
                  ar="المصادر، ومتى يكون غيرنا أنسب لك"
                />
              </a>
            </p>
          </Part>

          <section class="begin" aria-labelledby="begin">
            <div>
              <h2 id="begin">
                <T en="Put it in your app" ar="ضعه في تطبيقك" />
              </h2>
              <p>
                <T
                  en="One component and one style sheet. It works with Vite, Next.js and Expo."
                  ar="مكوّن واحد وملف أنماط واحد. يعمل مع Vite وNext.js وExpo."
                />
              </p>
              <a class="button" href="/docs/install/">
                <T en="Install Muharrir" ar="ثبّت محرّر" />
              </a>
            </div>
            <Code html={snippets.start} />
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
