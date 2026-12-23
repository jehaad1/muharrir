import { build, type JSONObject } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import type { GetServerSideProps } from "next";
import { useState } from "react";

interface Props {
  readonly doc: JSONObject;
}

/** The document comes from the server as plain JSON. */
export const getServerSideProps: GetServerSideProps<Props> = async () => ({
  props: { doc: build.doc(build.h(1, build.text("Notes")), build.p(build.text("مرحبا"))) },
});

export default function Home({ doc }: Props): React.JSX.Element {
  const [text, setText] = useState("");
  return (
    <main>
      <Editor preset="blocks" content={doc} onChange={(change) => setText(change.getText())} />
      <output>{text}</output>
    </main>
  );
}
