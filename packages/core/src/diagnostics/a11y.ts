import type { ProseNode } from "../kernel/index.ts";

/** One accessibility finding (a lint, not a validity error: the document is fine, readers may struggle). */
export interface A11yIssue {
  /** `alt-missing` · `heading-skip` · `table-header` · `link-empty`. */
  readonly code: "alt-missing" | "heading-skip" | "table-header" | "link-empty";
  /** Block id of the offending node (or `null` when it has none). */
  readonly blockId: string | null;
  readonly type: string;
  /** Document position of the node (valid for the document the lint ran on). */
  readonly pos: number;
  /** The document's configuration makes this finding mandatory (`image.requireAlt`), not just advice. */
  readonly required: boolean;
}

const MAX = 200;

/**
 * Accessibility lint for a document (`EC-MED-21`, `docs/internals/edge-cases.md`): images without alternative text (an empty `alt` is a
 * deliberate *decorative* mark and passes), heading levels that skip (`h2` → `h4`), tables without a header row.
 * O(n); run it on idle (status bar) or on demand, never per keystroke.
 *
 * @example
 * lintAccessibility(editor.tiptap.state.doc).map((i) => i.code);
 * @since 1.0.0
 */
export function lintAccessibility(doc: ProseNode): readonly A11yIssue[] {
  const out: A11yIssue[] = [];
  let lastHeading = 0;
  const add = (code: A11yIssue["code"], node: ProseNode, pos: number): void => {
    if (out.length >= MAX) return;
    const id = node.attrs["id"];
    out.push({
      code,
      blockId: typeof id === "string" ? id : null,
      type: node.type.name,
      pos,
      required: code === "alt-missing" && node.type.spec["muharrirRequireAlt"] === true,
    });
  };
  /** A link whose visible text is only whitespace has no name for assistive technology ("link", and nothing else). */
  const checkLinks = (block: ProseNode, pos: number): void => {
    let run: { href: string; text: string; at: number } | null = null;
    const flush = (): void => {
      if (run && run.text.trim() === "") add("link-empty", block, run.at);
      run = null;
    };
    block.forEach((child, offset) => {
      const link = child.isText ? child.marks.find((m) => m.type.name === "link") : undefined;
      if (!link || child.text === undefined) {
        flush();
        return;
      }
      const href = String(link.attrs["href"] ?? "");
      if (run && run.href === href) run.text += child.text;
      else {
        flush();
        run = { href, text: child.text, at: pos + 1 + offset };
      }
    });
    flush();
  };
  doc.descendants((node, pos) => {
    if (out.length >= MAX) return false;
    const name = node.type.name;
    if (node.isTextblock) checkLinks(node, pos);
    if (name === "image" && (node.attrs["alt"] === null || node.attrs["alt"] === undefined))
      add("alt-missing", node, pos);
    if (name === "heading") {
      const level = Number(node.attrs["level"]);
      if (lastHeading > 0 && level > lastHeading + 1) add("heading-skip", node, pos);
      lastHeading = level;
    }
    if (name === "table") {
      let header = false;
      node.descendants((n, p) => {
        if (n.type.name === "tableHeader") header = true;
        if (n.isTextblock) checkLinks(n, pos + 1 + p);
        return true;
      });
      if (!header) add("table-header", node, pos);
      return false;
    }
    return true;
  });
  return out;
}
