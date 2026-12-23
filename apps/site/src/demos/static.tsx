import { Content } from "@muharrir/react/ssr";
import { type DemoProps, LETTER } from "./_content.ts";

export default function Static({ lang, theme }: DemoProps) {
  return <Content content={LETTER[lang]} theme={theme} />;
}
