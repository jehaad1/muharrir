import { MarkdownManager } from "@tiptap/markdown";
import type { KernelExtension } from "./engine.ts";
import type { JSONContent } from "./tiptap.ts";

/** Markdown ⇄ ProseMirror-JSON codec built from the same extension instances as the editor. */
export interface MarkdownCodec {
  parse(markdown: string): JSONContent;
  serialize(doc: JSONContent): string;
  /** Does an extension say how this node or mark is written? */
  renders(type: string): boolean;
  /** Node types the last `serialize` wrote as plain content, because nothing says how they are written. */
  readonly plain: ReadonlySet<string>;
}

/**
 * Block nodes that Markdown spells inline (`text ![img](u) text`) arrive nested in a paragraph; the schema would drop
 * them silently. Split the paragraph around them instead (no silent loss).
 */
function hoistBlocks(
  node: JSONContent,
  isBlock: (type: string) => boolean | undefined,
): JSONContent {
  const children = node.content;
  if (!children) return node;
  const mapped = children.map((c) => hoistBlocks(c, isBlock));
  if (node.type !== "paragraph" || !mapped.some((c) => c.type && isBlock(c.type)))
    return { ...node, content: mapped };
  const out: JSONContent[] = [];
  let run: JSONContent[] = [];
  const flush = (): void => {
    if (run.length > 0) out.push({ ...node, content: run });
    run = [];
  };
  for (const c of mapped) {
    if (c.type && isBlock(c.type)) {
      flush();
      out.push(c);
    } else run.push(c);
  }
  flush();
  // A paragraph is replaced by several siblings: the caller flattens this marker.
  return { type: "__hoisted__", content: out };
}

const flatten = (node: JSONContent): JSONContent => {
  if (!node.content) return node;
  const content = node.content.flatMap((c) => {
    const f = flatten(c);
    return f.type === "__hoisted__" ? (f.content ?? []) : [f];
  });
  return { ...node, content };
};

/** Rewrite inline nodes bottom-up (`fn` returns the node to keep, or a replacement). */
function mapInline(node: JSONContent, fn: (n: JSONContent) => JSONContent): JSONContent {
  const mapped = node.content
    ? { ...node, content: node.content.map((c) => mapInline(c, fn)) }
    : node;
  return node.type === "text" ? fn(mapped) : mapped;
}

/**
 * Create a codec; works without a DOM and without an editor instance. `isBlock` answers `undefined` for a type the
 * schema does not have; `ownText` is the text of a node that describes itself.
 */
export function createMarkdownCodec(
  extensions: readonly KernelExtension[],
  isBlock: (type: string) => boolean | undefined = () => false,
  inline?: (n: JSONContent) => JSONContent,
  ownText: (n: JSONContent) => string = () => "",
): MarkdownCodec {
  const manager = new MarkdownManager({ extensions: [...extensions] });
  const renders = (type: string): boolean => manager["getHandlersForNodeType"](type).length > 0;
  const plain = new Set<string>();
  // The library writes nothing at all for a node without a renderer. Its content is written in its place instead.
  const render = manager.renderNodeToMarkdown.bind(manager);
  manager.renderNodeToMarkdown = (node, parent, index, level, meta) => {
    const { type } = node;
    if (!type || type === "text" || renders(type)) return render(node, parent, index, level, meta);
    plain.add(type);
    const own = ownText(node);
    const content = own ? [{ type: "text", text: own }] : (node.content ?? []);
    if (content.length === 0) return "";
    return content.some((c) => c.type === "text" || isBlock(c.type ?? "") === false)
      ? render({ type: "paragraph", content }, parent, index, level)
      : manager.renderNodes(content, node, "\n\n", index, level);
  };
  return {
    parse: (markdown) => {
      const doc = flatten(hoistBlocks(manager.parse(markdown), isBlock));
      return inline ? mapInline(doc, inline) : doc;
    },
    serialize: (doc) => {
      plain.clear();
      return manager.serialize(doc);
    },
    renders,
    plain,
  };
}
