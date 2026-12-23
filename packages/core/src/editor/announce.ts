import type { Emitter } from "../events/emitter.ts";
import { ANNOUNCE_META, type EventMap } from "../events/types.ts";
import type { MessageParams, Translator } from "../i18n/translator.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { LimitKind } from "./limits-guard.ts";
import type { GuardHooks } from "./mode-guard.ts";

/** Raise the `announce` event when a transaction carries {@link ANNOUNCE_META} (a command asking to be spoken). */
export function announceFrom(
  transaction: { getMeta(key: string): unknown },
  t: Translator,
  emitter: Emitter<EventMap>,
): void {
  const said = transaction.getMeta(ANNOUNCE_META) as
    | { key: MessageKey; params?: MessageParams }
    | undefined;
  if (said) emitter.emit("announce", { message: t.t(said.key, said.params) });
  else {
    // Undo and redo of the page are spoken, like those of a database inside it (EC-UND-09). Remote and Yjs-origin
    // transactions never carry the local `history$` meta, so a collaborator's edit is silent.
    const h = transaction.getMeta("history$") as { redo?: boolean } | undefined;
    if (h) emitter.emit("announce", { message: t.t(h.redo ? "history.redone" : "history.undone") });
  }
}

/** The guard's refusal of an edit to a locked block: spoken, not shown (the block shakes). */
export function lockedSaid(emitter: Emitter<EventMap>, t: Translator): () => void {
  return () => emitter.emit("announce", { message: t.t("lock.blocked") });
}

/** The refusal of an edit that would exceed a content limit (EC-LIM-03): one `notice` code + message per limit, also spoken. */
export function limitSaid(
  emitter: Emitter<EventMap>,
  t: Translator,
): (kind: LimitKind, max: number) => void {
  return (kind, max) => {
    const message = t.t(`limit.${kind}`, { max });
    emitter.emit("notice", { code: `limit.${kind}`, message, level: "warning" });
    emitter.emit("announce", { message });
  };
}

/** Guard callbacks bound to an editor's emitter and translator. */
export function guardHooks(emitter: Emitter<EventMap>, t: Translator): GuardHooks {
  return { onLocked: lockedSaid(emitter, t), onLimit: limitSaid(emitter, t) };
}
