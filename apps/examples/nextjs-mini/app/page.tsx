import { MiniEditor } from "./mini-editor";

/** A Server Component page: only the editor itself is a client component. */
export default function Page(): React.JSX.Element {
  return (
    <main>
      <h1>Muharrir · mini editor</h1>
      <p className="hint">
        Bold <kbd>Ctrl/⌘+B</kbd>, italic <kbd>Ctrl/⌘+I</kbd>, link <kbd>Ctrl/⌘+K</kbd>, undo{" "}
        <kbd>Ctrl/⌘+Z</kbd>. Try typing Arabic: the direction follows the text.
      </p>
      <MiniEditor />
    </main>
  );
}
