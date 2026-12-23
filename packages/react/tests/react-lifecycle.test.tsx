import type { MuharrirEditor } from "@muharrir/core";
import { act, render, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { describe, expect, it } from "vitest";
import { Editor } from "../src/index.ts";

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("EC-RCT-01 · StrictMode, remounts and documentKey", () => {
  it("StrictMode double mounting delivers onReady once for the kept editor, with one surface and no destroyed instance", async () => {
    const ready: MuharrirEditor[] = [];
    const { container } = render(
      <StrictMode>
        <Editor preset="blocks" content={doc("a")} onReady={(e) => ready.push(e)} />
      </StrictMode>,
    );
    await waitFor(() => expect(ready.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(new Set(ready).size).toBe(1);
    expect(ready[0]?.isDestroyed).toBe(false);
    expect(container.querySelectorAll("[contenteditable=true]")).toHaveLength(1);
  });

  it("changing documentKey swaps the editor (the old one is destroyed, the new one has the new content); the content prop alone does not", async () => {
    const seen: MuharrirEditor[] = [];
    let setKey: (k: string) => void = () => undefined;
    let setContent: (t: string) => void = () => undefined;
    function Host(): React.JSX.Element {
      const [key, k] = useState("one");
      const [text, t] = useState("first");
      setKey = k;
      setContent = t;
      return (
        <Editor
          preset="blocks"
          documentKey={key}
          content={doc(text)}
          onReady={(e) => seen.push(e)}
        />
      );
    }
    render(<Host />);
    await waitFor(() => expect(seen).toHaveLength(1));
    act(() => setContent("changed without a key")); // an inline object literal changes identity every render
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.getText()).toBe("first");
    act(() => setKey("two"));
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[0]?.isDestroyed).toBe(true);
    expect(seen[1]?.getText()).toBe("changed without a key");
  });
});

describe("EC-RCT-07 · two editors on one page", () => {
  it("keep independent state: typing into one never changes the other, and each has its own toolbar", async () => {
    const ready: Record<string, MuharrirEditor> = {};
    const { container } = render(
      <>
        <Editor preset="blocks" content={doc("left")} onReady={(e) => (ready["l"] = e)} />
        <Editor preset="blocks" content={doc("right")} onReady={(e) => (ready["r"] = e)} />
      </>,
    );
    await waitFor(() => expect(Object.keys(ready)).toHaveLength(2));
    act(() => {
      ready["l"]?.commands.insertText("X");
    });
    expect(ready["l"]?.getText()).toContain("X");
    expect(ready["r"]?.getText()).toBe("right");
    expect(container.querySelectorAll("[role=toolbar]").length).toBe(2);
  });
});
