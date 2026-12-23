import { diffBlocks, snapshotBlocks } from "../events/block-changes.ts";
import type { BlockChange, ChangeEvent, ChangeSource } from "../events/types.ts";
import type { JSONObject } from "../internal/json.ts";
import type { ContentEngine } from "../io/content-engine.ts";
import type { ProseNode } from "../kernel/index.ts";

/** Lazy document serialization shared by `editor.getJSON()` and change events (one conversion per document value). */
export interface DocSerializer {
  /** Full (non-compact) JSON of a document, cached per immutable document value. */
  fullJSON(doc: ProseNode): JSONObject;
  /** Compact JSON by default; `{ compact: false }` returns the full form. */
  jsonOf(doc: ProseNode, o?: { compact?: boolean }): JSONObject;
  /** The event handed to `onChange` listeners: every getter is lazy (never serialize on the keystroke path). */
  makeEvent(
    doc: ProseNode,
    source: ChangeSource,
    version: number,
    prevDoc: ProseNode,
    dirty: (version: number) => boolean,
  ): ChangeEvent;
}

/** Create the serializer for one editor. */
export function createDocSerializer(engine: ContentEngine): DocSerializer {
  const jsonCache = new WeakMap<ProseNode, JSONObject>();
  const fullJSON = (doc: ProseNode): JSONObject => {
    let json = jsonCache.get(doc);
    if (!json) {
      json = doc.toJSON() as JSONObject; // as-ok: PM JSON is JSON-safe
      jsonCache.set(doc, json);
    }
    return json;
  };
  const jsonOf = (doc: ProseNode, o?: { compact?: boolean }): JSONObject =>
    o?.compact === false ? fullJSON(doc) : engine.compact(fullJSON(doc));
  return {
    fullJSON,
    jsonOf,
    makeEvent(doc, source, version, prevDoc, dirty) {
      let changes: readonly BlockChange[] | null = null;
      return {
        source,
        version,
        dirty: dirty(version),
        changes() {
          changes ??= diffBlocks(snapshotBlocks(prevDoc), snapshotBlocks(doc));
          return changes;
        },
        getJSON: (o) => jsonOf(doc, o),
        getHTML: () => engine.toHTML(fullJSON(doc)),
        getMarkdown: (o) => engine.toMarkdown(fullJSON(doc), o ?? {}).output,
        getText: () => engine.toText(fullJSON(doc)),
      };
    },
  };
}
