import "@muharrir/styles/muharrir.css";
import type { MuharrirEditor, PresetName } from "@muharrir/core";
import { Editor } from "@muharrir/react";
import { Profiler, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
// The generator is a pure module; `@muharrir/testing`'s index also pulls in vitest, which must not reach the browser.
import { generateDoc } from "../../../packages/testing/src/big-doc.ts";

/**
 * Performance harness (docs/internals/performance.md §4): `/perf.html?blocks=5000&preset=blocks`. It renders ONE editor over a generated,
 * deterministic document and exposes `window.__perf` for `tests/perf/*.spec.ts` (Playwright + CDP).
 */
interface PerfApi {
  readyMs: number;
  paintMs: number;
  commits: number;
  editor: MuharrirEditor | null;
  /** Mount and unmount `n` small editors (leak gate). */
  cycle(n: number): Promise<void>;
}
declare global {
  interface Window {
    __perf: PerfApi;
  }
}

const params = new URLSearchParams(window.location.search);
const blocks = Number(params.get("blocks") ?? 1000);
const preset = (params.get("preset") ?? "blocks") as PresetName;
const doc = generateDoc({ blocks, mix: "rich", seed: 1 });
const t0 = performance.now();

const perf: PerfApi = {
  readyMs: 0,
  paintMs: 0,
  commits: 0,
  editor: null,
  async cycle(n) {
    const small = generateDoc({ blocks: 200, mix: "rich", seed: 2 });
    const host = document.createElement("div");
    document.body.append(host);
    for (let i = 0; i < n; i++) {
      const root: Root = createRoot(host);
      root.render(<Editor preset="blocks" content={small} />);
      await new Promise((r) => setTimeout(r, 0));
      root.unmount();
    }
    host.remove();
  },
};
window.__perf = perf;

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Profiler
      id="editor"
      onRender={() => {
        perf.commits++;
      }}
    >
      <Editor
        preset={preset}
        content={doc}
        theme="light"
        statusBar={params.get("status") !== "0"}
        toolbar={params.get("toolbar") !== "0"}
        bubble={params.get("bubble") !== "0"}
        blocks={params.get("blocks_ui") !== "0"}
        onReady={(editor) => {
          perf.editor = editor;
          perf.readyMs = performance.now() - t0;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              perf.paintMs = performance.now() - t0;
            }),
          );
        }}
      />
    </Profiler>
  </StrictMode>,
);
