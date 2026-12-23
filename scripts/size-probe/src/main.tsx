import { Editor } from "@muharrir/react";
import { createRoot } from "react-dom/client";

const preset = import.meta.env["VITE_PRESET"] === "mini" ? "mini" : "blocks";
createRoot(document.getElementById("root") as HTMLElement).render(<Editor preset={preset} />);
