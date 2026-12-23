import { MuharrirError } from "@muharrir/core";

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping the characters XML 1.0 forbids is the point
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

/** Escape text for an XML text node or attribute value; characters XML 1.0 forbids are dropped. */
export function esc(text: string): string {
  return text
    .replace(FORBIDDEN, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A parsed element (local names: the namespace prefix is dropped, `w:val` is `val`). */
export interface XmlElement {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly (XmlElement | string)[];
}

/** Hard limits for hostile input. */
export interface XmlLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
}

// module-state-ok: immutable defaults
const DEFAULT_LIMITS: XmlLimits = { maxDepth: 128, maxNodes: 1_000_000 };

const local = (name: string): string => name.slice(name.indexOf(":") + 1);

const ENTITY = /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g;
function decode(text: string): string {
  return text.replace(ENTITY, (whole, body: string) => {
    switch (body) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default: {
        const code = body.startsWith("#x")
          ? Number.parseInt(body.slice(2), 16)
          : Number(body.slice(1));
        return Number.isInteger(code) &&
          code > 0 &&
          code <= 0x10ffff &&
          !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code)
          : whole;
      }
    }
  });
}

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

/**
 * Minimal non-validating XML parser for OOXML parts. DOCTYPE/ENTITY declarations are refused (no entity expansion,
 * so no billion-laughs), depth and node count are capped, and only the five predefined and numeric entities decode.
 */
export function parseXml(source: string, limits: XmlLimits = DEFAULT_LIMITS): XmlElement {
  if (/<!DOCTYPE|<!ENTITY/i.test(source))
    throw new MuharrirError("E_SCHEMA", "XML with a DOCTYPE or entity declarations is refused.");
  interface Open {
    name: string;
    attrs: Record<string, string>;
    children: (XmlElement | string)[];
  }
  const stack: Open[] = [];
  let root: XmlElement | null = null;
  let nodes = 0;
  let i = 0;
  const addText = (text: string): void => {
    const top = stack[stack.length - 1];
    if (top && text !== "") top.children.push(text);
  };
  while (i < source.length) {
    const lt = source.indexOf("<", i);
    if (lt === -1) {
      addText(decode(source.slice(i)));
      break;
    }
    if (lt > i) addText(decode(source.slice(i, lt)));
    if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) throw new MuharrirError("E_SCHEMA", "Unterminated XML comment.");
      i = end + 3;
    } else if (source.startsWith("<![CDATA[", lt)) {
      const end = source.indexOf("]]>", lt + 9);
      if (end === -1) throw new MuharrirError("E_SCHEMA", "Unterminated CDATA section.");
      addText(source.slice(lt + 9, end));
      i = end + 3;
    } else if (source.startsWith("<?", lt)) {
      const end = source.indexOf("?>", lt + 2);
      if (end === -1) throw new MuharrirError("E_SCHEMA", "Unterminated processing instruction.");
      i = end + 2;
    } else if (source.startsWith("</", lt)) {
      const end = source.indexOf(">", lt + 2);
      if (end === -1) throw new MuharrirError("E_SCHEMA", "Unterminated closing tag.");
      const open = stack.pop();
      if (!open) throw new MuharrirError("E_SCHEMA", "Unbalanced closing tag.");
      const element: XmlElement = { name: open.name, attrs: open.attrs, children: open.children };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(element);
      else root = element;
      i = end + 1;
    } else {
      const end = source.indexOf(">", lt + 1);
      if (end === -1) throw new MuharrirError("E_SCHEMA", "Unterminated tag.");
      const selfClosing = source[end - 1] === "/";
      const inner = source.slice(lt + 1, selfClosing ? end - 1 : end);
      const nameEnd = inner.search(/[\s]/);
      const name = local(nameEnd === -1 ? inner : inner.slice(0, nameEnd));
      const attrs: Record<string, string> = {};
      if (nameEnd !== -1) {
        for (const m of inner.slice(nameEnd).matchAll(ATTR)) {
          const key = m[1];
          if (key && !key.startsWith("xmlns")) attrs[local(key)] = decode(m[3] ?? m[4] ?? "");
        }
      }
      if (++nodes > limits.maxNodes)
        throw new MuharrirError("E_LIMIT", "XML has too many elements.");
      if (selfClosing) {
        const element: XmlElement = { name, attrs, children: [] };
        const parent = stack[stack.length - 1];
        if (parent) parent.children.push(element);
        else root = element;
      } else {
        if (stack.length >= limits.maxDepth)
          throw new MuharrirError("E_LIMIT", "XML is nested too deeply.");
        stack.push({ name, attrs, children: [] });
      }
      i = end + 1;
    }
  }
  if (stack.length > 0 || !root) throw new MuharrirError("E_SCHEMA", "XML is not well formed.");
  return root;
}

/** Child elements named `name` (local name). */
export function elements(parent: XmlElement | undefined, name?: string): readonly XmlElement[] {
  if (!parent) return [];
  return parent.children.filter(
    (c): c is XmlElement => typeof c !== "string" && (name === undefined || c.name === name),
  );
}

/** The first child element named `name`. */
export function first(parent: XmlElement | undefined, name: string): XmlElement | undefined {
  return elements(parent, name)[0];
}

/** Concatenated text of an element. */
export function textOf(element: XmlElement): string {
  return element.children.map((c) => (typeof c === "string" ? c : textOf(c))).join("");
}
