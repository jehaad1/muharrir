import { KernelNodeBuilder, mergeAttributes, runCommand } from "../../kernel/index.ts";
import { defineFeature, type FeatureDefinition } from "../../registry/types.ts";

/** Soft line break inside a text block. */
export const hardBreak: FeatureDefinition<"hardBreak"> = /* @__PURE__ */ defineFeature({
  id: "hardBreak",
  group: "text",
  nodes: ["hardBreak"],
  agent: { description: "A line break within a paragraph." },
  keymap: {
    setHardBreak: {
      keys: ["Shift-Enter", "Mod-Enter"],
      description: "Insert line break",
      command: "setHardBreak",
    },
  },
  extensions: () => [
    KernelNodeBuilder.create({
      name: "hardBreak",
      inline: true,
      group: "inline",
      selectable: false,
      linebreakReplacement: true,
      parseHTML: () => [{ tag: "br" }],
      renderHTML: ({ HTMLAttributes }) => ["br", mergeAttributes(HTMLAttributes)],
      markdownTokenName: "br",
      parseMarkdown: () => ({ type: "hardBreak" }),
      renderMarkdown: () => "  \n",
      addCommands() {
        return {
          setHardBreak:
            () =>
            ({ commands }) =>
              commands.first([
                () => commands.exitCode(),
                () => commands.insertContent({ type: this.name }),
              ]),
        };
      },
      addKeyboardShortcuts() {
        return {
          "Mod-Enter": () => runCommand(this.editor, "setHardBreak"),
          "Shift-Enter": () => runCommand(this.editor, "setHardBreak"),
        };
      },
    }),
  ],
});
