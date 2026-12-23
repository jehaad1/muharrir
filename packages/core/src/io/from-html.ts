import { MuharrirError } from "../internal/errors.ts";
import type { JSONObject } from "../internal/json.ts";
import { ProseDOMParser, type Schema } from "../kernel/index.ts";

/** Parse untrusted HTML into document JSON using the schema's parse rules. Needs a DOM (the `document` option). */
export function htmlToJSON(html: string, schema: Schema, document: Document | null): JSONObject {
  if (!document?.defaultView) {
    throw new MuharrirError(
      "E_UNSUPPORTED",
      "HTML import needs a DOM: pass the `document` option (`window.document` of jsdom or happy-dom) where there is no page.",
    );
  }
  const parsed = new document.defaultView.DOMParser().parseFromString(html, "text/html");
  const node = ProseDOMParser.fromSchema(schema).parse(parsed.body, { preserveWhitespace: false });
  return node.toJSON() as JSONObject; // as-ok: PM JSON is JSON-safe
}
