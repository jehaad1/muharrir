import {
  type CommandProps,
  type KernelExtension,
  KernelExtensionBuilder,
  type Plugin,
} from "../kernel/index.ts";

/** An engine plugin (opaque to adapter packages; they build it with their own library, e.g. `y-prosemirror`). */
export type KernelPlugin = Plugin;

/**
 * Wrap engine plugins as an extension adapters can return from `SyncAdapter.extensions()`. This is the seam that lets
 * `@muharrir/collab` stay free of direct ProseMirror/TipTap imports (ADR-25).
 */
export function createKernelExtension(spec: {
  readonly name: string;
  readonly priority?: number;
  readonly plugins: () => readonly KernelPlugin[];
  /** Editor commands the adapter provides (e.g. `undo`/`redo` when it owns undo). */
  readonly commands?: Readonly<Record<string, () => (props: CommandProps) => boolean>>;
  /** Key bindings: key → command name. */
  readonly keys?: Readonly<Record<string, string>>;
}): KernelExtension {
  return KernelExtensionBuilder.create({
    name: spec.name,
    priority: spec.priority ?? 50,
    addProseMirrorPlugins: () => [...spec.plugins()],
    addCommands: () => ({ ...(spec.commands ?? {}) }) as never, // as-ok: command table of the adapter
    addKeyboardShortcuts() {
      const editor = this.editor;
      return Object.fromEntries(
        Object.entries(spec.keys ?? {}).map(([key, command]) => [
          key,
          () =>
            (editor.commands as unknown as Record<string, (() => boolean) | undefined>)[
              command
            ]?.() ?? false, // as-ok: dynamic command lookup
        ]),
      );
    },
  });
}
