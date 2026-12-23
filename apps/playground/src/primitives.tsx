import "@muharrir/styles/muharrir.css";
import { Editor, Sheet, Tooltip } from "@muharrir/react";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";

const params = new URLSearchParams(location.search);
const rtl = params.has("rtl");

function Demo(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  return (
    <div className="pg-controls pg-pad">
      <Tooltip label="Bold" shortcut="Ctrl+B">
        <button type="button" className="muharrir-btn">
          B
        </button>
      </Tooltip>
      <Tooltip label="Italic">
        <button type="button" className="muharrir-btn">
          I
        </button>
      </Tooltip>
      <button type="button" className="muharrir-btn" onClick={() => setOpen(true)}>
        Open sheet
      </button>
      <output aria-label="Picked">{picked}</output>
      <Sheet open={open} label="Insert block" onClose={() => setOpen(false)}>
        <ul className="pg-list">
          {["Paragraph", "Heading", "Quote", "Table"].map((name) => (
            <li key={name}>
              <button
                type="button"
                className="muharrir-btn"
                onClick={() => {
                  setPicked(name);
                  setOpen(false);
                }}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <Page title="Primitives" dir={rtl ? "rtl" : "ltr"}>
        <Editor preset="comment" locale={rtl ? "ar" : "en"} toolbar={false}>
          <Demo />
        </Editor>
      </Page>
    </StrictMode>,
  );
