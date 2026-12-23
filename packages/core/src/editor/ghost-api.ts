import { canShowGhost, GHOST_META, ghostKey } from "../features/ghost/state.ts";
import type { Kernel } from "../kernel/index.ts";

/** `editor.ghost`: inline suggestions (the AI package drives it; any host can). */
export interface GhostApi {
  /** The `ghost` feature is on. */
  readonly enabled: boolean;
  /** Show `text` after the caret. Refused (`false`) unless the caret is at the end of a plain textblock, the editor is editable and no IME composition is running. */
  show(text: string): boolean;
  clear(): void;
  /** Would `show` be accepted right now (caret at the end of a plain textblock, editable, not composing)? Cheap: ask before spending a request. */
  canShow(): boolean;
  /** The current suggestion, if any. */
  current(): { readonly text: string; readonly pos: number } | null;
  /** Accept all or the next word (same as `Tab` / `Mod-→`). */
  accept(part?: "all" | "word"): boolean;
}

/** Build `editor.ghost` over the kernel. */
export function createGhostApi(deps: {
  readonly kernel: () => Kernel | null;
  readonly enabled: boolean;
  readonly canEdit: () => boolean;
}): GhostApi {
  const live = (): Kernel | null => {
    const k = deps.kernel();
    return k && !k.isDestroyed ? k : null;
  };
  return {
    enabled: deps.enabled,
    canShow() {
      const k = live();
      return (
        !!k &&
        deps.enabled &&
        deps.canEdit() &&
        canShowGhost(k.state) &&
        !(k.isMounted && k.tiptap.view.composing)
      );
    },
    show(text) {
      const k = live();
      if (!k || text === "" || !this.canShow()) return false;
      k.dispatch(k.state.tr.setMeta(GHOST_META, { text }).setMeta("addToHistory", false));
      return ghostKey.getState(k.state) !== null;
    },
    clear() {
      const k = live();
      if (k && deps.enabled && ghostKey.getState(k.state))
        k.dispatch(k.state.tr.setMeta(GHOST_META, null).setMeta("addToHistory", false));
    },
    current() {
      const k = live();
      return k && deps.enabled ? (ghostKey.getState(k.state) ?? null) : null;
    },
    accept(part = "all") {
      const k = live();
      if (!k || !deps.enabled) return false;
      return (
        (k.tiptap.commands as unknown as Record<string, () => boolean>)[
          part === "all" ? "ghostAccept" : "ghostAcceptWord"
        ]?.() === true
      ); // as-ok: dynamic command table
    },
  };
}
