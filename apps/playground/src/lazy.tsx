import "@muharrir/styles/muharrir.css";
import { build, type JSONObject } from "@muharrir/core";
import { Button, LazyEditor } from "@muharrir/react";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page, Readout } from "./page.tsx";

/** 300 rows, one editor at a time: each row is static `<Content>` until the user shows intent. */
const ROWS = 300;
const seed = (i: number): JSONObject => build.doc(build.p(build.text(`Row ${i}, click to edit`)));

function App(): React.JSX.Element {
  const [rows, setRows] = useState<readonly JSONObject[]>(() =>
    Array.from({ length: ROWS }, (_, i) => seed(i)),
  );
  const [commits, setCommits] = useState(0);
  return (
    <Page title="Lazy editors" controls={<Readout label="Commits">{commits}</Readout>}>
      <ul className="pg-list pg-rows pg-sheet">
        {rows.map((row, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed list of rows
          <li key={i}>
            <LazyEditor
              label={`Row ${i}`}
              content={row}
              onCommit={(json) => {
                setCommits((c) => c + 1);
                setRows((r) => r.map((x, j) => (j === i ? json : x)));
              }}
            />
          </li>
        ))}
      </ul>
      <Button variant="outline">After the list</Button>
    </Page>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
