import {
  createStore,
  type PresenceAdapter,
  type PresenceUser,
  type StableRange,
  type UserRef,
} from "@muharrir/core";
import type { Awareness } from "y-protocols/awareness";

// module-state-ok: immutable color set (each ≥ 3:1 against the light and the dark page background)
const PALETTE: readonly string[] = [
  "#d9480f",
  "#2b8a3e",
  "#1971c2",
  "#9c36b5",
  "#c2255c",
  "#0b7285",
  "#a61e4d",
  "#5f3dc4",
  "#e67700",
  "#087f5b",
];

/**
 * A deterministic color per user id: the same person has the same color on every client.
 * @example
 * ```tsx
 * import { colorFor } from "@muharrir/collab";
 *
 * colorFor("user-1"); // the same color for the same person, everywhere
 * ```
 */
export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? "#1971c2";
}

interface AwarenessState {
  user?: { id?: unknown; name?: unknown; color?: unknown; avatarUrl?: unknown };
  selection?: StableRange | null;
  typing?: boolean;
  focusedBlock?: string | null;
}

/**
 * Presence over a Yjs `Awareness`: everyone but me, one entry per user id (two tabs of one person show once),
 * colors deterministic from the id. Local state is published through `setLocal` (callers throttle).
 */
export function yjsPresence(awareness: Awareness, user: UserRef | undefined): PresenceAdapter {
  const store = createStore<readonly PresenceUser[]>([]);
  const compute = (): readonly PresenceUser[] => {
    const byId = new Map<string, PresenceUser>();
    awareness.getStates().forEach((raw, clientId) => {
      if (clientId === awareness.clientID) return;
      const s = raw as AwarenessState;
      const id = typeof s.user?.id === "string" ? s.user.id : `client-${clientId}`;
      const name = typeof s.user?.name === "string" ? s.user.name : "Anonymous";
      const found: PresenceUser = {
        id,
        name,
        color: typeof s.user?.color === "string" ? s.user.color : colorFor(id),
        ...(typeof s.user?.avatarUrl === "string" ? { avatarUrl: s.user.avatarUrl } : {}),
        ...(s.selection !== undefined ? { selection: s.selection } : {}),
        ...(typeof s.typing === "boolean" ? { typing: s.typing } : {}),
        ...(s.focusedBlock !== undefined ? { focusedBlock: s.focusedBlock } : {}),
      };
      // Two tabs of the same user: the one with a selection wins, otherwise the first seen.
      const prev = byId.get(id);
      if (!prev || (!prev.selection && found.selection)) byId.set(id, found);
    });
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  };
  const onChange = (): void => {
    const next = compute();
    const prev = store.getSnapshot();
    const same =
      prev.length === next.length &&
      prev.every((p, i) => JSON.stringify(p) === JSON.stringify(next[i]));
    if (!same) store.set(next);
  };
  if (user)
    awareness.setLocalStateField("user", {
      id: user.id,
      name: user.name,
      color: user.color ?? colorFor(user.id),
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    });
  awareness.on("change", onChange);
  onChange();
  return {
    users: store,
    setLocal(state) {
      for (const [k, v] of Object.entries(state)) awareness.setLocalStateField(k, v);
    },
    destroy() {
      awareness.off("change", onChange);
      // Leaving: peers would otherwise see this person until their timeout (30 s), with the connection still open.
      awareness.setLocalState(null);
    },
  };
}
