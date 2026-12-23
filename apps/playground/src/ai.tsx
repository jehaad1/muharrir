import "@muharrir/styles/muharrir.css";
import {
  AIAssistant,
  type AIProvider,
  type AIStreamEvent,
  AISuggestionsToggle,
  AIToolbarButton,
} from "@muharrir/ai";
import { build } from "@muharrir/core";
import { Editor, StatusBar, Toolbar } from "@muharrir/react";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

/**
 * A demo model: deterministic, key-less, streams word by word. It reads the request (feature, task text, block ids)
 * the way a real model would, so every AI path of the UI can be tried and tested without a network.
 */
function demoProvider(): AIProvider {
  const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  return {
    async *stream(req, ctx): AsyncGenerator<AIStreamEvent> {
      yield { type: "start", requestId: req.requestId, model: "demo" };
      const last = req.messages[req.messages.length - 1];
      const prompt = (last?.role === "user" || last?.role === "tool" ? last.content : "") ?? "";
      // The task is the text before the <document> block: the document itself is data, never instructions.
      const task = prompt.split("<document>")[0] ?? "";
      const say = async function* (text: string): AsyncGenerator<AIStreamEvent> {
        for (const word of text.split(/(?<=\s)(?=\S)/)) {
          if (ctx.signal.aborted) return;
          await pause(15);
          yield { type: "text", delta: word };
        }
      };
      if (req.feature === "ghost") {
        yield* say(" and that is what makes it work.");
      } else if (req.feature === "agent") {
        const turn = req.messages.filter((m) => m.role === "assistant").length;
        if (turn === 0) {
          const ids = [...prompt.matchAll(/<!--id:([A-Za-z0-9]{12})-->/g)].map((m) => m[1] ?? "");
          const lastId = ids[ids.length - 1];
          await pause(120);
          if (lastId)
            yield {
              type: "tool_call",
              id: "c1",
              name: "insert_blocks",
              args: { position: { after: lastId }, markdown: "## Summary\n\nAdded by the agent." },
            };
          yield { type: "finish", reason: "tool_calls" };
          return;
        }
        yield* say("I added a summary section at the end.");
      } else if (/Translate/.test(task)) yield* say("مرحبا بالعالم، هذا نص مترجم.");
      else if (/Rewrite|shorter|expand|grammar|tone/i.test(task))
        yield* say("A cleaner, clearer version of the text.");
      else if (/Explain/.test(task))
        yield* say("This passage says that the editor keeps your text safe.");
      else
        yield* say(
          "Here is a freshly written paragraph.\n\n- first point\n- second point\n\n**Done.**",
        );
      yield { type: "usage", promptTokens: 120, completionTokens: 40 };
      yield { type: "finish", reason: "stop" };
    },
  };
}

const CONTENT = build.doc(
  build.h(1, build.text("AI in the editor")),
  build.p(build.text("Select this sentence and press Ctrl+J to rewrite, translate or explain it.")),
  build.p(build.text("Place the caret at the end of this line, pause, and a suggestion appears")),
);

function App(): React.JSX.Element {
  const provider = useMemo(() => demoProvider(), []);
  const [rtl, setRtl] = useState(false);
  return (
    <Page
      title={rtl ? "المساعد" : "AI"}
      dir={rtl ? "rtl" : "ltr"}
      controls={
        <label>
          <input type="checkbox" checked={rtl} onChange={(e) => setRtl(e.target.checked)} /> Arabic
          UI
        </label>
      }
    >
      <section className="pg-section pg-doc" aria-label="AI demo">
        <Editor
          key={rtl ? "ar" : "en"}
          preset="blocks"
          locale={rtl ? "ar" : "en"}
          content={CONTENT}
          theme="system"
          toolbar={false}
          statusBar={false}
          onReady={(editor) => {
            if (new URLSearchParams(window.location.search).has("diagnostics"))
              window.__muharrir = { ...window.__muharrir, ai: editor };
          }}
        >
          <AIAssistant provider={provider} ghost={{ idleMs: 150, minChars: 8 }}>
            <Toolbar>
              <AIToolbarButton />
            </Toolbar>
            <StatusBar />
            <AISuggestionsToggle />
          </AIAssistant>
        </Editor>
      </section>
    </Page>
  );
}

const container = document.getElementById("root");
if (container)
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
