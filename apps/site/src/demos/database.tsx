import { build } from "@muharrir/core";
import { DatabaseBlocks, memoryDatabaseAdapter, templateData } from "@muharrir/database";
import { Editor } from "@muharrir/react";
import { useMemo } from "react";
import type { DemoProps } from "./_content.ts";

export default function Database({ lang, theme }: DemoProps) {
  const [adapter, content] = useMemo(() => {
    const now = Date.now();
    let n = 0;
    const ids = () => `row${++n}`;
    const tasks = templateData("tasks", { now, locale: lang, ids });
    const rows = tasks.rows.map((row) => ({ ...row, createdAt: now, updatedAt: now }));
    return [
      memoryDatabaseAdapter({
        locale: lang,
        ids,
        databases: { tasks: { schema: tasks.schema, rows } },
      }),
      build.doc(build.node("database", { databaseId: "tasks", viewId: "table" }), build.p()),
    ] as const;
  }, [lang]);
  return (
    <Editor
      preset="blocks"
      frame="none"
      width="full"
      features={{ database: true }}
      content={content}
      locale={lang}
      theme={theme}
    >
      <DatabaseBlocks adapter={adapter} />
    </Editor>
  );
}
