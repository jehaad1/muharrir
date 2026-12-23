import { build, type JSONObject } from "@muharrir/core";
import { Content } from "@muharrir/react";
import type { GetStaticProps } from "next";

interface Props {
  readonly doc: JSONObject;
}

export const getStaticProps: GetStaticProps<Props> = async () => ({
  props: {
    doc: build.doc(build.h(1, build.text("Published")), build.p(build.text("No editor here."))),
  },
});

/** A finished page: static HTML, no editor. */
export default function Published({ doc }: Props): React.JSX.Element {
  return <Content content={doc} />;
}
