import type { Metadata } from "@shadow-js/dusk";
import { For } from "@shadow-js/web";
import { Footer, Header } from "../components/header.tsx";
import { T } from "../components/text.tsx";

export const metadata: Metadata = {
  title: "Brand",
  description: "The Muharrir mark, its colors and its type, with files to download.",
};

const LOGOS = [
  { file: "logo", ground: "paper" },
  { file: "logo-ar", ground: "paper" },
  { file: "logo-on-dark", ground: "night" },
  { file: "logo-ar-on-dark", ground: "night" },
  { file: "mark", ground: "paper" },
  { file: "icon", ground: "paper" },
] as const;
const COLORS = [
  ["Pencil blue", "الأزرق", "#1d49d6"],
  ["Pencil red", "الأحمر", "#ee4128"],
  ["Ink", "الحبر", "#12172b"],
  ["Night", "الليل", "#0f1738"],
  ["Paper", "الورق", "#ffffff"],
] as const;

export default function Brand() {
  return (
    <>
      <Header />
      <main id="content" class="brand-page">
        <h1>
          <T en="A pencil with two ends" ar="قلم بطرفين" />
        </h1>
        <p class="lead">
          <T
            en="Editors and teachers mark up paper with a pencil that is blue at one end and red at the other. Ours writes left to right with the blue end and right to left with the red one."
            ar="يصحّح المحررون والمعلمون بقلم أزرق من طرف وأحمر من الآخر. قلمنا يكتب بالأزرق من اليسار إلى اليمين، وبالأحمر من اليمين إلى اليسار."
          />
        </p>
        <img class="pencil" src="/demo/pencil.png" alt="" width="1400" height="760" />
        <h2>
          <T en="The mark" ar="الشعار" />
        </h2>
        <p>
          <T
            en="Two paragraph signs stand back to back, one for each direction. Blue is always on the left, in every language, so the mark is never mirrored. Leave space around it as wide as one stem and its bowl."
            ar="علامتا فقرة ظهرًا لظهر، واحدة لكل اتجاه. الأزرق على اليسار دائمًا في كل اللغات، فلا يُعكس الشعار أبدًا. واترك حوله فراغًا بعرض نصفه."
          />
        </p>
        <ul class="logos" dir="ltr">
          <For each={LOGOS}>
            {(logo: (typeof LOGOS)[number]) => (
              <li data-ground={logo.ground}>
                <a href={`/brand/${logo.file}.svg`} download>
                  <img src={`/brand/${logo.file}.svg`} alt={`${logo.file}.svg`} height="64" />
                </a>
              </li>
            )}
          </For>
        </ul>
        <h2>
          <T en="Color" ar="اللون" />
        </h2>
        <ul class="inks">
          <For each={COLORS}>
            {(c: (typeof COLORS)[number]) => (
              <li>
                <span style={{ background: c[2] }} />
                <strong>
                  <T en={c[0]} ar={c[1]} />
                </strong>
                <code dir="ltr">{c[2]}</code>
              </li>
            )}
          </For>
        </ul>
        <h2>
          <T en="Type" ar="الخط" />
        </h2>
        <p>
          <T
            en="Headlines are set in JF Qantara, text in JF Mizan and code in JF Satr Mono. Each draws Latin and Arabic as one family, so neither script looks borrowed. They are free under the SIL Open Font License."
            ar="العناوين بخط JF قنطرة، والنص بخط JF ميزان، والشفرة بخط JF سطر. كل خط منها يرسم العربية واللاتينية عائلةً واحدة. وهي مجانية برخصة SIL للخطوط المفتوحة."
          />
        </p>
        <div class="type-sample">
          <p lang="en" dir="ltr">
            Margin notes, 1258
          </p>
          <p lang="ar" dir="rtl">
            هوامش الورّاقين، 1258
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}
