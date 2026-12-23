import {
  Decoration,
  DecorationSet,
  type EditorView,
  type KernelExtension,
  KernelExtensionBuilder,
  Plugin,
  PluginKey,
  type ProseNode,
} from "../kernel/index.ts";
import type { PresenceUser } from "../sync/types.ts";
import { locateBlocks, resolveStablePoint } from "./stable-range.ts";

/** Transaction meta: the presence list changed, rebuild the remote carets (no document change). */
export const PRESENCE_META = "muharrir:presence";

const COLOR = /^#[0-9a-f]{3,8}$/i;

/** Plugin key (state: the current decoration set). */
export const presenceKey: PluginKey<DecorationSet> = new PluginKey("muharrirPresence");

function caret(user: PresenceUser, doc: Document): HTMLElement {
  const el = doc.createElement("span");
  el.className = "muharrir-presence-caret";
  el.setAttribute("data-user", user.id);
  el.setAttribute("aria-hidden", "true");
  if (user.typing) el.setAttribute("data-typing", "");
  if (COLOR.test(user.color)) el.style.setProperty("--muharrir-presence-color", user.color);
  const label = doc.createElement("span");
  label.className = "muharrir-presence-label";
  label.textContent = user.name; // never markup
  el.append(label);
  return el;
}

function build(doc: ProseNode, users: readonly PresenceUser[], dom: Document): DecorationSet {
  const wanted = new Set<string>();
  for (const u of users) {
    if (u.selection) {
      wanted.add(u.selection.start.blockId);
      wanted.add(u.selection.end.blockId);
    }
    if (u.focusedBlock) wanted.add(u.focusedBlock);
  }
  const located = locateBlocks(doc, wanted);
  const decorations: Decoration[] = [];
  for (const u of users) {
    const style = COLOR.test(u.color) ? `--muharrir-presence-color:${u.color}` : "";
    if (u.selection) {
      const a = resolveStablePoint(doc, u.selection.start, located);
      const b = resolveStablePoint(doc, u.selection.end, located);
      if (a !== null && b !== null) {
        const from = Math.min(a, b);
        const to = Math.max(a, b);
        if (to > from)
          decorations.push(
            Decoration.inline(from, to, {
              class: "muharrir-presence-selection",
              "data-user": u.id,
              ...(style ? { style } : {}),
            }),
          );
        decorations.push(
          Decoration.widget(to, () => caret(u, dom), {
            side: 1,
            key: `presence-${u.id}-${u.typing ? "t" : "i"}`,
            ignoreSelection: true,
            stopEvent: () => true,
          }),
        );
      }
    }
    const block = u.focusedBlock ? located.get(u.focusedBlock) : undefined;
    if (block)
      decorations.push(
        Decoration.node(block.pos, block.pos + block.size, {
          "data-presence": u.id,
          ...(style ? { style } : {}),
        }),
      );
  }
  return DecorationSet.create(doc, decorations);
}

/**
 * Remote carets, selections and focused-block markers as decorations (never DOM overlays): rebuilt when the presence
 * list changes, mapped through transactions otherwise, so carets do not jump. Nothing is inserted next to the local
 * caret while an IME composition is running (it would cancel it).
 */
export function presenceExtension(
  users: () => readonly PresenceUser[],
  dom: Document | null,
): KernelExtension {
  return KernelExtensionBuilder.create({
    name: "muharrirPresence",
    addProseMirrorPlugins: () => {
      let view: EditorView | null = null;
      return [
        new Plugin<DecorationSet>({
          key: presenceKey,
          state: {
            init: () => DecorationSet.empty,
            apply(tr, set, _old, state) {
              const document = dom ?? view?.dom.ownerDocument ?? null;
              if (tr.getMeta(PRESENCE_META) === true && document)
                return build(state.doc, users(), document);
              return tr.docChanged ? set.map(tr.mapping, tr.doc) : set;
            },
          },
          view(v) {
            view = v;
            return {
              destroy() {
                view = null;
              },
            };
          },
          props: {
            decorations(state) {
              const set = presenceKey.getState(state) ?? DecorationSet.empty;
              if (!view?.composing) return set;
              const { $from } = state.selection;
              return set.remove(set.find($from.start(), $from.end()));
            },
          },
        }),
      ];
    },
  });
}
