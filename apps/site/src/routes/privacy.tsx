import type { Metadata } from "@shadow-js/dusk";
import { Footer, Header } from "../components/header.tsx";
import { T } from "../components/text.tsx";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What this site keeps, and where.",
};

export default function Privacy() {
  return (
    <>
      <Header />
      <main id="content" class="plain prose">
        <h1>
          <T en="Privacy" ar="الخصوصية" />
        </h1>
        <p>
          <T
            en="This site has no accounts, no cookies and no analytics. What you type in the examples stays in your browser and is gone when you close the page."
            ar="لا حسابات في هذا الموقع ولا ملفات ارتباط ولا إحصاءات. ما تكتبه في الأمثلة يبقى في متصفحك ويزول حين تغلق الصفحة."
          />
        </p>
        <p>
          <T
            en="Your browser remembers two choices for you: the language and the theme. The company that hosts the site sees ordinary request logs, such as your IP address."
            ar="يتذكر متصفحك اختيارين فقط: اللغة والوضع الفاتح أو الداكن. والشركة التي تستضيف الموقع ترى سجلات الطلبات المعتادة، مثل عنوان IP."
          />
        </p>
        <p>
          <T en="Questions:" ar="للأسئلة:" /> <a href="mailto:hi@jehaad.com">hi@jehaad.com</a>
        </p>
      </main>
      <Footer />
    </>
  );
}
