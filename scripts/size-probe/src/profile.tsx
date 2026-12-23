import {
  ArticleEditor,
  ChatEditor,
  CommentEditor,
  InlineEditor,
  MiniEditor,
} from "@muharrir/react/profiles";
import { createRoot } from "react-dom/client";

// Probe: a small profile editor (no `@muharrir/react` main entry, no full catalogue).
const Editors = {
  article: ArticleEditor,
  chat: ChatEditor,
  comment: CommentEditor,
  inline: InlineEditor,
  mini: MiniEditor,
};
const Picked =
  Editors[(import.meta.env["VITE_PROFILE"] as keyof typeof Editors | undefined) ?? "comment"];
createRoot(document.getElementById("root") as HTMLElement).render(<Picked />);
