import { AIAssistant, AIToolbarButton } from "@muharrir/ai";
import { Editor, Toolbar } from "@muharrir/react";
import { useMemo } from "react";
import { type DemoProps, doc, p } from "./_content.ts";
import { pageModel } from "./_server.ts";

export default function AI({ lang, theme }: DemoProps) {
  const ar = lang === "ar";
  const provider = useMemo(() => pageModel(ar), [ar]);
  const content = doc(
    p(
      ar
        ? "حدّد هذه الجملة ثم اضغط زر الذكاء في الشريط لتعيد كتابتها."
        : "Select this sentence, then press the AI button in the toolbar to rewrite it.",
    ),
    p(
      ar
        ? "ضع المؤشر في آخر هذا السطر وانتظر لحظة"
        : "Put the caret at the end of this line and wait a moment",
    ),
  );
  return (
    <Editor
      preset="blocks"
      frame="none"
      toolbar={false}
      content={content}
      locale={lang}
      theme={theme}
      slots={{
        header: (
          <AIAssistant provider={provider} ghost={{ idleMs: 500, minChars: 8 }}>
            <Toolbar>
              <AIToolbarButton />
            </Toolbar>
          </AIAssistant>
        ),
      }}
    />
  );
}
