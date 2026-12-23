import "@muharrir/styles/muharrir.css";
import { scriptedProvider } from "@muharrir/ai";
import { yjsSync } from "@muharrir/collab";
import { build, createEditor } from "@muharrir/core";
import { memoryDatabaseAdapter } from "@muharrir/database";
import { checkDomProps } from "@muharrir/expo";
import { DomEditor } from "@muharrir/expo/dom";
import { fromDocx, tableToCsv, toDocx } from "@muharrir/export";
import { Editor } from "@muharrir/react";
import { Content } from "@muharrir/react/ssr";
import { createRoot } from "react-dom/client";

const doc = build.doc(
  build.h(1, build.text("Smoke")),
  build.p(build.text("Installed from tarballs.")),
);
const out = toDocx(doc);
void fromDocx(out.bytes);
void tableToCsv;
void memoryDatabaseAdapter;
void scriptedProvider;
void yjsSync;
void checkDomProps;
void DomEditor;
void createEditor;

createRoot(document.getElementById("root") as HTMLElement).render(
  <>
    <Editor preset="blocks" content={doc} />
    <Content content={doc} />
  </>,
);
