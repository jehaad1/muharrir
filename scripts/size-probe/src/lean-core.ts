import { createEditor } from "@muharrir/core/lean";
import { chat } from "@muharrir/core/profiles";

// Probe: the headless engine of the `chat` profile, mounted. No React, no UI.
const editor = createEditor({ ...chat });
editor.mount(document.getElementById("root") as HTMLElement);
