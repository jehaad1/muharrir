import { Editor } from "@muharrir/react";
import { useMemo } from "react";
import { type DemoProps, doc, p } from "./_content.ts";
import { pageUploads } from "./_server.ts";

export default function Media({ lang, theme }: DemoProps) {
  const uploads = useMemo(() => pageUploads(), []);
  const content = doc(
    p(
      lang === "ar"
        ? "أفلت صورة هنا، أو الصقها، أو اكتب /صورة في سطر جديد."
        : "Drop a picture here, paste one, or type /image on a new line.",
    ),
    {
      type: "image",
      attrs: {
        src: "/demo/pencil.png",
        width: 60,
        alt: lang === "ar" ? "قلم أزرق وأحمر" : "A pencil, blue at one end and red at the other",
      },
    },
    p(),
  );
  return (
    <Editor
      preset="blocks"
      frame="none"
      {...uploads}
      content={content}
      locale={lang}
      theme={theme}
    />
  );
}
