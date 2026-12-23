import { build } from "@muharrir/core";
import { Content } from "@muharrir/react/ssr";

const DOC = build.doc(
  build.h(1, build.text("Published page")),
  build.p(
    build.text("Rendered by a "),
    build.text("Server Component", build.mark("bold")),
    build.text(": no editor, no hooks, no client JavaScript for this content."),
  ),
  build.ul([build.p(build.text("Static"))], [build.p(build.text("Accessible"))]),
  build.p(build.text("هذه فقرة عربية: يتبع الاتجاه النص تلقائيًا.")),
);

/** `@muharrir/react/ssr` in a React Server Component: the document ships as HTML only. */
export default function ReadPage(): React.JSX.Element {
  return (
    <main>
      <Content content={DOC} theme="light" lang="en" />
    </main>
  );
}
