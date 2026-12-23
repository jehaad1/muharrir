import { build, createEditor } from "@muharrir/core";
import { fromDocx, toDocx } from "@muharrir/export";
import { Content } from "@muharrir/react/ssr";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const doc = build.doc(build.h(1, build.text("Node smoke")), build.p(build.text("headless")));
const editor = createEditor({ preset: "blocks", content: doc });
if (!editor.getMarkdown().output.includes("# Node smoke")) throw new Error("markdown");
const { bytes } = toDocx(editor.getJSON());
const back = await fromDocx(bytes);
if (!JSON.stringify(back.json).includes("headless")) throw new Error("docx round trip");
if (!renderToString(createElement(Content, { content: doc })).includes("Node smoke"))
  throw new Error("ssr");
console.log("node smoke ok");
