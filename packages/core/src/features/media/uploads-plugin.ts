import type { Translator } from "../../i18n/translator.ts";
import {
  Decoration,
  DecorationSet,
  type EditorState as EditorStateT,
  KernelExtensionBuilder,
  NodeSelection,
  Plugin,
  PluginKey,
  type ProseNode as ProseNodeT,
  ReplaceAroundStep,
  ReplaceStep,
  type Transaction,
} from "../../kernel/index.ts";
import { setAttrs } from "./attrs.ts";
import type { UploadBridge } from "./bridge.ts";

/** Meta that makes the plugin rebuild its decorations (sent when an upload changes state). */
export const UPLOADS_REFRESH = "muharrirUploadsRefresh";
// module-state-ok: immutable lookup
const MEDIA: ReadonlySet<string> = new Set(["image", "video", "audio", "embed"]);
const key = new PluginKey<DecorationSet>("muharrirUploads");

const uploadIdOf = (node: ProseNodeT): string | null => {
  const id = node.attrs["uploadId"];
  return typeof id === "string" ? id : null;
};

/** Find the node bound to `id`: its position, or `null` (the one O(n) scan, run only on rare events). */
export function findUploadNode(
  doc: ProseNodeT,
  id: string,
): { readonly pos: number; readonly node: ProseNodeT } | null {
  let found: { pos: number; node: ProseNodeT } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (uploadIdOf(node) === id) found = { pos, node };
    return found === null && !node.isTextblock;
  });
  return found;
}

/** Upload ids carried by nodes inside a fragment (a replaced range or an inserted slice). */
function idsIn(fragment: {
  descendants(f: (node: ProseNodeT) => boolean | undefined): void;
}): string[] {
  const out: string[] = [];
  fragment.descendants((node) => {
    const id = uploadIdOf(node);
    if (id) out.push(id);
    return !node.isTextblock;
  });
  return out;
}

/** Ids of placeholders inserted / removed by a transaction (steps are inspected, never the whole document). */
function touched(tr: Transaction): { inserted: string[]; removed: string[] } {
  const inserted: string[] = [];
  const removed: string[] = [];
  tr.steps.forEach((step, i) => {
    if (!(step instanceof ReplaceStep) && !(step instanceof ReplaceAroundStep)) return;
    inserted.push(...idsIn(step.slice.content));
    const before = tr.docs[i];
    if (before) removed.push(...idsIn(before.slice(step.from, step.to).content));
  });
  return { inserted, removed };
}

/** Completed uploads whose placeholder re-entered the document (redo, paste of a placeholder, …). */
function restoreCompleted(
  state: EditorStateT,
  inserted: ReadonlySet<string>,
  bridge: UploadBridge,
): Transaction | null {
  let tr: Transaction | null = null;
  for (const id of inserted) {
    const url = bridge.manager?.finalUrl(id);
    const at = url ? findUploadNode(state.doc, id) : null;
    if (!url || !at) continue;
    tr ??= state.tr;
    setAttrs(tr, at.pos, at.node.attrs, { ...at.node.attrs, src: url, uploadId: null });
  }
  return tr;
}

function decorate(doc: ProseNodeT, bridge: UploadBridge, t: Translator): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    const id = uploadIdOf(node);
    if (id) {
      const record = bridge.manager?.get(id);
      const state =
        record?.status === "failed" || record?.status === "aborted"
          ? "failed"
          : record || bridge.resuming
            ? "uploading"
            : "interrupted"; // EC-MED-15: a placeholder nobody is uploading for
      const label = t.t(
        state === "failed"
          ? "upload.error"
          : state === "interrupted"
            ? "upload.interrupted"
            : "upload.uploading",
      );
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          "data-upload-state": state,
          // The label is our own i18n string; JSON quoting makes it a valid CSS string for `content: var(...)`.
          style: `--muharrir-upload-label:${JSON.stringify(label)}`,
        }),
      );
    }
    return !node.isTextblock;
  });
  return DecorationSet.create(doc, decorations);
}

/**
 * Binds media placeholders to the upload manager (`docs/internals/edge-cases.md §Uploads`):
 *  - decorations expose the state (`uploading` / `failed` / `interrupted`) to CSS and the UI;
 *  - a placeholder that comes back through undo/redo/paste after its upload finished gets its final `src` (EC-MED-12);
 *  - a deleted placeholder aborts its upload (EC-MED-11).
 * Cost is proportional to what a transaction changed: steps are inspected, never the document.
 */
export function uploadsExtension(
  bridge: UploadBridge,
  t: Translator,
): ReturnType<typeof KernelExtensionBuilder.create> {
  return KernelExtensionBuilder.create({
    name: "muharrirUploads",
    priority: 800,
    addProseMirrorPlugins: () => [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_config, state) => decorate(state.doc, bridge, t),
          apply(tr, set) {
            if (tr.getMeta(UPLOADS_REFRESH)) return decorate(tr.doc, bridge, t);
            if (!tr.docChanged) return set;
            return touched(tr).inserted.length > 0
              ? decorate(tr.doc, bridge, t)
              : set.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations: (state) => key.getState(state) ?? null,
          // The frame is `contenteditable=false`: ProseMirror leaves a click there with the old selection, so a
          // click on the media itself selects the block (the caption stays the editable part).
          handleClickOn(view, _pos, node, nodePos, event) {
            const target = event.target;
            if (!MEDIA.has(node.type.name) || !(target instanceof Element)) return false;
            if (!target.closest(".muharrir-media__frame")) return false;
            view.dispatch(
              view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)),
            );
            return true;
          },
        },
        appendTransaction(transactions, _old, state) {
          const changed = transactions.filter((t) => t.docChanged);
          if (changed.length === 0) return null;
          const inserted = new Set<string>();
          const removed = new Set<string>();
          for (const t of changed) {
            const seen = touched(t);
            for (const id of seen.inserted) inserted.add(id);
            for (const id of seen.removed) removed.add(id);
          }
          const tr = restoreCompleted(state, inserted, bridge);
          const gone = [...removed].filter(
            (id) => !inserted.has(id) && !findUploadNode(state.doc, id),
          );
          if (gone.length > 0) bridge.onDeleted?.(gone);
          return tr ? tr.setMeta("addToHistory", false).setMeta(UPLOADS_REFRESH, true) : null;
        },
      }),
    ],
  });
}
